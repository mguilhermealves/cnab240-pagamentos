/* Interface web do CNAB 240 Pagamentos. Depende de js/cnab240.js (window.CNAB240). */
(function () {
  'use strict';
  const C = window.CNAB240;
  const U = C.util;
  const $ = function (s, el) { return (el || document).querySelector(s); };
  const $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  const armazenamento = {
    ler: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    gravar: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } }
  };

  function baixar(nome, texto) {
    const blob = new Blob([texto], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function lerArquivoLocal(file) {
    return new Promise(function (ok, falha) {
      const r = new FileReader();
      r.onload = function () { ok(r.result); };
      r.onerror = function () { falha(r.error); };
      r.readAsText(file, 'ISO-8859-1');
    });
  }

  function hojeISO(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function carimbo() {
    const d = new Date();
    return hojeISO(d).replace(/-/g, '') + '_' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
  }

  // ---------------------------------------------------------------------------
  // Tema e abas
  // ---------------------------------------------------------------------------
  const temaSalvo = armazenamento.ler('cnab240.tema');
  const prefereEscuro = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.tema = temaSalvo || (prefereEscuro ? 'escuro' : 'claro');
  $('#tema').addEventListener('click', function () {
    const t = document.documentElement.dataset.tema === 'escuro' ? 'claro' : 'escuro';
    document.documentElement.dataset.tema = t;
    armazenamento.gravar('cnab240.tema', t);
  });

  function abrirAba(nome) {
    $$('.aba').forEach(function (b) { b.classList.toggle('ativa', b.dataset.aba === nome); });
    $$('.painel').forEach(function (p) { p.classList.toggle('ativo', p.id === 'aba-' + nome); });
    window.scrollTo(0, 0);
  }
  $$('.aba').forEach(function (b) { b.addEventListener('click', function () { abrirAba(b.dataset.aba); }); });

  // ---------------------------------------------------------------------------
  // LEITOR
  // ---------------------------------------------------------------------------
  const estado = { arquivo: null, texto: '', nome: '', linhaSel: null };

  function carregarTexto(texto, nome) {
    estado.texto = texto;
    estado.nome = nome || 'arquivo';
    estado.arquivo = C.lerArquivo(texto);
    estado.linhaSel = null;
    renderLeitor();
    abrirAba('leitor');
    const primeiroErro = estado.arquivo.linhas.find(function (l) { return l.problemas.some(function (p) { return p.nivel === 'erro'; }); });
    selecionarLinha(primeiroErro ? primeiroErro.numero : 1);
  }

  const drop = $('#drop');
  $('#arquivo').addEventListener('change', function (e) {
    const f = e.target.files[0];
    if (f) lerArquivoLocal(f).then(function (t) { carregarTexto(t, f.name); });
    e.target.value = '';
  });
  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('sobre'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('sobre'); });
  });
  drop.addEventListener('drop', function (e) {
    const f = e.dataTransfer.files[0];
    if (f) lerArquivoLocal(f).then(function (t) { carregarTexto(t, f.name); });
  });
  $('#btn-colar').addEventListener('click', function () {
    $('#colar-box').hidden = !$('#colar-box').hidden;
    if (!$('#colar-box').hidden) $('#colar-texto').focus();
  });
  $('#btn-ler-colado').addEventListener('click', function () {
    const t = $('#colar-texto').value;
    if (t.trim()) carregarTexto(t, 'conteudo_colado.txt');
  });

  function remessaExemplo() {
    const amanha = new Date(); amanha.setDate(amanha.getDate() + 1);
    return C.gerarRemessa(C.exemplo(240, amanha)).texto;
  }
  $('#btn-exemplo-rem').addEventListener('click', function () { carregarTexto(remessaExemplo(), 'remessa_exemplo.rem'); });
  $('#btn-exemplo-ret').addEventListener('click', function () {
    carregarTexto(C.simularRetorno(remessaExemplo(), { modo: 'aleatorio', percentual: 35, semente: 7 }).texto, 'retorno_exemplo.ret');
  });

  function nivelLinha(l) {
    if (l.problemas.some(function (p) { return p.nivel === 'erro'; })) return 'erro';
    if (l.problemas.length) return 'aviso';
    return 'ok';
  }

  function descricaoLinha(l) {
    const v = l.valores;
    switch (l.layout.id) {
      case 'headerArquivo': return esc(v.nomeEmpresa || '') + '<small>' + esc(v.banco + ' ' + (v.nomeBanco || '')) + '</small>';
      case 'headerLote': return 'Lote ' + esc(String(parseInt(v.lote, 10))) + '<small>' + esc(C.dominios.formaLancamento[v.formaLancamento] || ('Forma ' + v.formaLancamento)) + '</small>';
      case 'segmentoA': {
        const oc = l.campos[l.campos.length - 1].codigos || [];
        const st = estado.arquivo.resumo.tipoArquivo === 'retorno' && oc.length ? ' · ' + oc.join(' ') : '';
        return 'A · ' + esc(v.nomeFavorecido) + '<small>' + esc(U.formatarMoeda(v.valorPagamento || 0) + st) + '</small>';
      }
      case 'segmentoB': return 'B · ' + esc(v.inscricao.replace(/^0+(?=\d{11})/, '')) + '<small>' + esc([v.cidade, v.uf].filter(Boolean).join(' / ') || 'dados do favorecido') + '</small>';
      case 'segmentoBPix': return 'B PIX · ' + esc(v.chavePix || '(dados bancários)') + '<small>' + esc(C.dominios.formaIniciacao[String(v.formaIniciacao).padStart(2, '0')] || '') + '</small>';
      case 'trailerLote': return 'Trailer lote ' + esc(String(parseInt(v.lote, 10) || '')) + '<small>' + esc(parseInt(v.qtdRegistros, 10) + ' reg. · ' + U.formatarMoeda(v.somaValores || 0)) + '</small>';
      case 'trailerArquivo': return 'Trailer de arquivo<small>' + esc(parseInt(v.qtdLotes, 10) + ' lote(s) · ' + parseInt(v.qtdRegistros, 10) + ' registros') + '</small>';
      default: return esc(l.layout.curto) + '<small>' + esc(l.linha.slice(0, 20)) + '</small>';
    }
  }

  function indentacao(l) {
    const r = l.layout.registro;
    return r === '3' ? 'indent2' : (r === '1' || r === '5') ? 'indent1' : '';
  }

  function card(rot, val, cls, peq) {
    return '<div class="card ' + (cls || '') + '"><div class="rot">' + esc(rot) + '</div><div class="val' + (peq ? ' peq' : '') + '">' + esc(val) + '</div></div>';
  }

  function renderLeitor() {
    const a = estado.arquivo, r = a.resumo;
    $('#resultado').hidden = false;
    let h = '';
    h += card('Arquivo', estado.nome, '', true);
    h += card('Tipo', r.tipoArquivo === 'retorno' ? 'Retorno' : r.tipoArquivo === 'remessa' ? 'Remessa' : 'Não identificado');
    h += card('Banco', (r.banco || '—') + ' ' + (r.nomeBanco || ''), '', true);
    h += card('Empresa', r.empresa || '—', '', true);
    h += card('Gerado em', (r.dataGeracao || '—') + (r.horaGeracao ? ' ' + r.horaGeracao.replace(/(\d\d)(\d\d)(\d\d)/, '$1:$2') : '') + (r.nsa ? ' · NSA ' + r.nsa : ''), '', true);
    h += card('Lotes · pagamentos', r.qtdLotes + ' · ' + r.qtdPagamentos);
    h += card('Valor total', U.formatarMoeda(r.valorTotal || 0));
    if (r.porStatus) {
      const ps = r.porStatus;
      if (ps.efetivado) h += card('Efetivados', ps.efetivado.qtd + ' · ' + U.formatarMoeda(ps.efetivado.valor), 'ok');
      if (ps.rejeitado) h += card('Rejeitados', ps.rejeitado.qtd + ' · ' + U.formatarMoeda(ps.rejeitado.valor), 'erro');
      if (ps.agendado) h += card('Agendados', ps.agendado.qtd + ' · ' + U.formatarMoeda(ps.agendado.valor), 'aviso');
      if (ps.pendente) h += card('Sem ocorrência', ps.pendente.qtd + ' · ' + U.formatarMoeda(ps.pendente.valor));
    }
    h += card('Validação', r.erros ? r.erros + ' erro(s)' : r.avisos ? 'Sem erros' : 'Tudo certo', r.erros ? 'erro' : r.avisos ? 'aviso' : 'ok');
    if (r.avisos) h += card('Avisos', String(r.avisos), 'aviso');
    $('#resumo').innerHTML = h;

    // Problemas
    if (a.problemas.length) {
      let p = '<details class="problemas"' + (a.problemas.length <= 12 ? ' open' : '') + '><summary>' + a.problemas.length + ' problema(s) encontrado(s)</summary><ul>';
      a.problemas.slice(0, 500).forEach(function (q) {
        const f = q.linha && q.campo ? estado.arquivo.linhas[q.linha - 1].layout.mapa[q.campo] : null;
        p += '<li data-linha="' + (q.linha || '') + '" data-campo="' + esc(q.campo || '') + '"><span class="tag ' + q.nivel + '">' + q.nivel + '</span>' +
          '<span>' + (q.linha ? '<b>Linha ' + q.linha + '</b>' + (f ? ' · pos. ' + f.s + '-' + f.e + ' ' + esc(f.nome) : '') + ': ' : '') + esc(q.msg) + '</span></li>';
      });
      if (a.problemas.length > 500) p += '<li>… e mais ' + (a.problemas.length - 500) + '</li>';
      p += '</ul></details>';
      $('#problemas').innerHTML = p;
      $$('#problemas li[data-linha]').forEach(function (li) {
        li.addEventListener('click', function () {
          if (li.dataset.linha) { mostrarSub('linhas'); selecionarLinha(+li.dataset.linha, li.dataset.campo); }
        });
      });
    } else {
      $('#problemas').innerHTML = '';
    }

    renderListaLinhas();
    renderPagamentos();
  }

  function renderListaLinhas() {
    const so = $('#so-problemas').checked;
    let h = '';
    estado.arquivo.linhas.forEach(function (l) {
      const n = nivelLinha(l);
      if (so && n === 'ok') return;
      h += '<div class="item-linha ' + indentacao(l) + (estado.linhaSel === l.numero ? ' sel' : '') + '" data-n="' + l.numero + '">' +
        '<span class="num">' + l.numero + '</span><span class="desc">' + descricaoLinha(l) + '</span>' +
        '<span class="st ' + (n === 'ok' ? '' : n) + '" title="' + (n === 'ok' ? 'OK' : l.problemas.length + ' problema(s)') + '"></span></div>';
    });
    $('#lista-linhas').innerHTML = h || '<p class="vazio" style="padding:12px">Nenhuma linha com problema.</p>';
    $$('#lista-linhas .item-linha').forEach(function (el) {
      el.addEventListener('click', function () { selecionarLinha(+el.dataset.n); });
    });
  }
  $('#so-problemas').addEventListener('change', renderListaLinhas);

  function mostrarRaw(raw) {
    return esc(raw).replace(/ /g, '<span class="espaco">·</span>');
  }

  function selecionarLinha(n, campoFoco) {
    const l = estado.arquivo && estado.arquivo.linhas[n - 1];
    if (!l) return;
    estado.linhaSel = n;
    $$('#lista-linhas .item-linha').forEach(function (el) { el.classList.toggle('sel', +el.dataset.n === n); });
    const sel = $('#lista-linhas .item-linha.sel');
    if (sel && sel.scrollIntoViewIfNeeded) sel.scrollIntoViewIfNeeded(); else if (sel) sel.scrollIntoView({ block: 'nearest' });

    let regua = '';
    for (let i = 1; i <= 240; i++) regua += i % 10 === 0 ? String(i).slice(-1) === '0' ? '|' : ' ' : (i % 5 === 0 ? '·' : ' ');
    let numeros = '';
    for (let i = 10; i <= 240; i += 10) { numeros = numeros.padEnd(i - String(i).length, ' ') + i; }

    let colorida = '';
    l.campos.forEach(function (r, i) {
      const cls = 'k' + (i % 6) + (r.problemas.some(function (p) { return p.nivel === 'erro'; }) ? ' com-erro' : r.problemas.length ? ' com-aviso' : '');
      colorida += '<span class="' + cls + '" data-id="' + r.campo.id + '" title="' + esc(r.campo.s + '-' + r.campo.e + ' · ' + r.campo.nome) + '">' + esc(r.raw) + '</span>';
    });

    const linhaProb = l.problemas.filter(function (p) { return !p.campo; });
    let h = '<h3>Linha ' + l.numero + ' · ' + esc(l.layout.nome) + '</h3>' +
      '<div class="meta">Registro ' + esc(l.layout.registro) + (l.layout.segmento ? ' · segmento ' + l.layout.segmento : '') + ' · ' + l.campos.length + ' campos · ' + l.bruto.length + ' posições</div>';
    if (linhaProb.length) {
      h += '<div class="msgs" style="margin-bottom:10px">' + linhaProb.map(function (p) { return '<div><span class="tag ' + p.nivel + '">' + p.nivel + '</span> ' + esc(p.msg) + '</div>'; }).join('') + '</div>';
    }
    h += '<div class="regua-wrap"><div class="regua">' + esc(numeros) + '\n' + esc(regua) + '</div><div class="linha-colorida">' + colorida + '</div></div>';
    h += '<div class="tabela-wrap"><table class="tabela"><thead><tr><th>Posição</th><th>Tam.</th><th>Campo</th><th>Tipo</th><th>Conteúdo</th><th>Interpretação</th></tr></thead><tbody>';
    l.campos.forEach(function (r) {
      const f = r.campo;
      const temErro = r.problemas.some(function (p) { return p.nivel === 'erro'; });
      const cls = temErro ? 'campo-erro' : r.problemas.length ? 'campo-aviso' : '';
      const extra = l.problemas.filter(function (p) { return p.campo === f.id && r.problemas.indexOf(p) < 0; });
      const msgs = r.problemas.concat(extra);
      h += '<tr class="' + cls + '" data-id="' + f.id + '"><td class="mono">' + String(f.s).padStart(3, '0') + '-' + String(f.e).padStart(3, '0') + '</td>' +
        '<td class="num">' + (f.e - f.s + 1) + '</td><td>' + esc(f.nome) + '</td><td>' + tipoTexto(f) + '</td>' +
        '<td class="mono">' + mostrarRaw(r.raw) + '</td><td>' + esc(r.texto) +
        (msgs.length ? '<div class="msgs">' + msgs.map(function (p) { return '<div class="' + (p.nivel === 'erro' ? 'e' : 'a') + '">' + esc(p.msg) + '</div>'; }).join('') + '</div>' : '') +
        '</td></tr>';
    });
    h += '</tbody></table></div>';
    const det = $('#detalhe');
    det.innerHTML = h;

    function focar(id) {
      $$('.linha-colorida span', det).forEach(function (s) { s.classList.toggle('foco', s.dataset.id === id); });
      $$('tr[data-id]', det).forEach(function (tr) { tr.classList.toggle('foco', tr.dataset.id === id); });
    }
    $$('.linha-colorida span', det).forEach(function (s) {
      s.addEventListener('click', function () {
        focar(s.dataset.id);
        const tr = $('tr[data-id="' + s.dataset.id + '"]', det);
        if (tr) tr.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    });
    $$('tr[data-id]', det).forEach(function (tr) { tr.addEventListener('mouseenter', function () { focar(tr.dataset.id); }); });
    if (campoFoco) {
      focar(campoFoco);
      const tr = $('tr[data-id="' + campoFoco + '"]', det);
      if (tr) tr.scrollIntoView({ block: 'center' });
    }
    if (window.innerWidth <= 820 && !campoFoco) det.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function tipoTexto(f) {
    switch (f.tipo) {
      case 'N': return 'Num';
      case 'V': return 'Num (' + f.dec + ' dec.)';
      case 'D': return 'Data';
      case 'H': return 'Hora';
      case 'B': return 'Brancos';
      default: return 'Alfa';
    }
  }

  function mostrarSub(nome) {
    $$('.subaba').forEach(function (b) { b.classList.toggle('ativa', b.dataset.sub === nome); });
    $('#sub-linhas').hidden = nome !== 'linhas';
    $('#sub-pagamentos').hidden = nome !== 'pagamentos';
    $('.filtro').style.visibility = nome === 'linhas' ? 'visible' : 'hidden';
  }
  $$('.subaba').forEach(function (b) { b.addEventListener('click', function () { mostrarSub(b.dataset.sub); }); });

  const ROTULO_STATUS = { efetivado: ['ok', 'Efetivado'], rejeitado: ['erro', 'Rejeitado'], agendado: ['aviso', 'Agendado'], pendente: ['neutro', 'Sem ocorrência'] };

  function renderPagamentos() {
    const a = estado.arquivo;
    const ret = a.resumo.tipoArquivo === 'retorno';
    let h = '<thead><tr><th>Linha</th><th>Lote</th><th>Forma</th><th>Favorecido</th><th>CPF/CNPJ</th><th>Destino</th><th>Data</th><th class="num">Valor</th><th>Seu número</th>' +
      (ret ? '<th>Status</th><th>Ocorrência</th>' : '') + '</tr></thead><tbody>';
    a.pagamentos.forEach(function (p) {
      const destino = p.chavePix ? 'PIX ' + p.chavePix : (p.banco + ' / ' + p.agencia.replace(/^0+(?=\d)/, '') + (p.dvAgencia ? '-' + p.dvAgencia : '') + ' / ' + p.conta.replace(/^0+(?=\d)/, '') + (p.dvConta ? '-' + p.dvConta : ''));
      const doc = (p.inscricao || '').replace(/^000(?=\d{11}$)/, '');
      h += '<tr><td><a href="#" data-l="' + p.linha + '">' + p.linha + '</a></td><td>' + esc(String(parseInt(p.lote, 10))) + '</td>' +
        '<td>' + esc(C.dominios.formaLancamento[p.formaLancamento] || p.formaLancamento) + '</td><td>' + esc(p.nome) + '</td>' +
        '<td class="mono">' + esc(doc) + '</td><td class="mono">' + esc(destino) + '</td>' +
        '<td>' + esc(U.dataValida(p.data) ? U.dataTexto(p.data) : p.data) + '</td><td class="num">' + esc(U.formatarMoeda(p.valor || 0)) + '</td><td>' + esc(p.seuNumero) + '</td>';
      if (ret) {
        const s = ROTULO_STATUS[p.status] || ['neutro', p.status];
        h += '<td><span class="tag ' + s[0] + '">' + s[1] + '</span></td><td>' + esc(p.ocorrencias.map(function (cd) { return cd + ' ' + (C.ocorrencias[cd] || ''); }).join('; ')) + '</td>';
      }
      h += '</tr>';
    });
    if (!a.pagamentos.length) h += '<tr><td colspan="11" class="vazio">Nenhum segmento A encontrado.</td></tr>';
    h += '</tbody>';
    $('#tabela-pagamentos').innerHTML = h;
    $$('#tabela-pagamentos a[data-l]').forEach(function (el) {
      el.addEventListener('click', function (e) { e.preventDefault(); mostrarSub('linhas'); selecionarLinha(+el.dataset.l); });
    });
  }

  // ---------------------------------------------------------------------------
  // GERADOR
  // ---------------------------------------------------------------------------
  const form = $('#form-gerador');
  const corpo = $('#g-tabela tbody');
  const selBanco = $('#g-banco-sel');

  selBanco.innerHTML = '<option value="">Outro…</option>' + Object.keys(C.bancos).map(function (k) {
    return '<option value="' + k + '">' + k + ' · ' + esc(C.bancos[k]) + '</option>';
  }).join('');
  selBanco.addEventListener('change', function () {
    if (selBanco.value) { $('#g-banco').value = selBanco.value; $('#g-nomeBanco').value = C.bancos[selBanco.value]; }
  });
  $('#g-banco').addEventListener('input', function () {
    const v = $('#g-banco').value.padStart(3, '0');
    selBanco.value = C.bancos[v] ? v : '';
    if (C.bancos[v]) $('#g-nomeBanco').value = C.bancos[v];
  });

  const COLS = [
    ['forma', 'w-forma'], ['nome', 'w-nome'], ['inscricao', 'w-doc'], ['banco', 'w-banco'], ['agencia', 'w-ag'], ['dvAgencia', 'w-dv'],
    ['conta', 'w-conta'], ['dvConta', 'w-dv'], ['chave', 'w-chave'], ['valor', 'w-valor'], ['data', 'w-data'], ['seuNumero', 'w-seu']
  ];

  function linhaPagamento(p) {
    p = p || {};
    const tr = document.createElement('tr');
    if (p.finalidadeTed) tr.dataset.finalidade = p.finalidadeTed;
    let h = '<td class="num idx"></td>';
    COLS.forEach(function (c) {
      const k = c[0];
      if (k === 'forma') {
        h += '<td><select data-k="forma" class="' + c[1] + '">' + Object.keys(C.formas).map(function (f) {
          return '<option value="' + f + '"' + (String(p.forma || 'TED').toUpperCase() === f ? ' selected' : '') + '>' + esc(C.formas[f]) + '</option>';
        }).join('') + '</select></td>';
      } else if (k === 'data') {
        let v = p.data instanceof Date ? hojeISO(p.data) : (p.data || '');
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(v)) v = v.split('/').reverse().join('-');
        h += '<td><input type="date" data-k="data" class="' + c[1] + '" value="' + esc(v) + '"></td>';
      } else {
        h += '<td><input data-k="' + k + '" class="' + c[1] + '" value="' + esc(p[k] == null ? '' : p[k]) + '"' +
          (k === 'valor' ? ' inputmode="decimal" placeholder="0,00"' : '') +
          (k === 'chave' ? ' placeholder="CPF, e-mail, +55…, aleatória"' : '') + '></td>';
      }
    });
    h += '<td><button type="button" class="btn pequeno" data-remover title="Remover">✕</button></td>';
    tr.innerHTML = h;
    $('[data-remover]', tr).addEventListener('click', function () { tr.remove(); numerar(); salvarGerador(); });
    $('[data-k="forma"]', tr).addEventListener('change', function () { ajustarCampos(tr); });
    ajustarCampos(tr);
    return tr;
  }

  function ajustarCampos(tr) {
    const forma = $('[data-k="forma"]', tr).value;
    const semConta = forma === 'PIX_CHAVE';
    ['banco', 'agencia', 'dvAgencia', 'conta', 'dvConta'].forEach(function (k) { $('[data-k="' + k + '"]', tr).disabled = semConta; });
    $('[data-k="chave"]', tr).disabled = forma !== 'PIX_CHAVE';
  }

  function numerar() {
    $$('tr', corpo).forEach(function (tr, i) { $('.idx', tr).textContent = i + 1; });
  }

  function adicionar(p) { corpo.appendChild(linhaPagamento(p)); numerar(); }

  function lerPagamentos() {
    return $$('tr', corpo).map(function (tr) {
      const p = {};
      $$('[data-k]', tr).forEach(function (el) { p[el.dataset.k] = el.value.trim(); });
      if (p.forma === 'PIX_CHAVE') { p.banco = ''; p.agencia = ''; p.dvAgencia = ''; p.conta = ''; p.dvConta = ''; }
      if (p.forma === 'TED') p.finalidadeTed = tr.dataset.finalidade || '';
      return p;
    });
  }

  function lerEmpresa() {
    const fd = new FormData(form);
    const o = {};
    fd.forEach(function (v, k) { o[k] = String(v).trim(); });
    return o;
  }

  function preencherEmpresa(e) {
    Object.keys(e).forEach(function (k) {
      const el = form.elements[k];
      if (el && typeof e[k] !== 'object') el.value = e[k];
    });
    $('#g-banco').dispatchEvent(new Event('input'));
  }

  function salvarGerador() {
    armazenamento.gravar('cnab240.gerador', { empresa: lerEmpresa(), pagamentos: lerPagamentos() });
  }

  form.addEventListener('input', function () { clearTimeout(salvarGerador.t); salvarGerador.t = setTimeout(salvarGerador, 400); });

  $('#g-add').addEventListener('click', function () {
    const ultimo = lerPagamentos().pop();
    const amanha = new Date(); amanha.setDate(amanha.getDate() + 1);
    adicionar({ forma: ultimo ? ultimo.forma : 'TED', data: ultimo ? ultimo.data : hojeISO(amanha) });
    const inp = $('tr:last-child [data-k="nome"]', corpo);
    if (inp) inp.focus();
  });
  $('#g-exemplo').addEventListener('click', function () {
    const amanha = new Date(); amanha.setDate(amanha.getDate() + 1);
    const ex = C.exemplo(Math.floor(Math.random() * 1e6), amanha);
    preencherEmpresa(ex.empresa);
    corpo.innerHTML = '';
    ex.pagamentos.forEach(function (p) { p.valor = String(p.valor).replace('.', ','); adicionar(p); });
    salvarGerador();
  });
  $('#g-limpar').addEventListener('click', function () {
    if (!corpo.children.length || confirmarLimpar()) { corpo.innerHTML = ''; salvarGerador(); $('#g-saida').innerHTML = ''; }
  });
  function confirmarLimpar() { try { return window.confirm('Remover todos os pagamentos da tabela?'); } catch (e) { return true; } }

  const CABECALHO_CSV = ['forma', 'nome', 'cpf_cnpj', 'banco', 'agencia', 'dv_agencia', 'conta', 'dv_conta', 'chave_pix', 'valor', 'data', 'seu_numero', 'finalidade_ted'];
  $('#g-modelo').addEventListener('click', function () {
    const linhas = [
      CABECALHO_CSV.join(';'),
      'TED;Papelaria Central Ltda;11222333000181;237;1234;;567890;1;;1.500,00;15/01/2027;NF1001;00005',
      'CC;Limpeza Total ME;11444777000161;341;4321;;12345;6;;890,10;15/01/2027;NF1002;',
      'PIX_CHAVE;Maria Souza;;;;;;;maria@exemplo.com.br;250,00;15/01/2027;NF1003;',
      'PIX_DADOS;Grafica Horizonte Ltda;19131243000197;104;0001;;1234567;8;;3.200,00;15/01/2027;NF1004;'
    ];
    baixar('modelo_pagamentos.csv', '﻿' + linhas.join('\r\n') + '\r\n');
  });

  function parseCsv(texto) {
    texto = texto.replace(/^﻿/, '');
    const sep = (texto.split(/\r?\n/)[0].match(/;/g) || []).length >= (texto.split(/\r?\n/)[0].match(/\t/g) || []).length ? ';' : '\t';
    const linhas = [];
    let campo = '', linha = [], aspas = false;
    for (let i = 0; i < texto.length; i++) {
      const ch = texto[i];
      if (aspas) {
        if (ch === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
        else if (ch === '"') aspas = false;
        else campo += ch;
      } else if (ch === '"') aspas = true;
      else if (ch === sep) { linha.push(campo); campo = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && texto[i + 1] === '\n') i++;
        linha.push(campo); campo = '';
        if (linha.some(function (x) { return x.trim(); })) linhas.push(linha);
        linha = [];
      } else campo += ch;
    }
    linha.push(campo);
    if (linha.some(function (x) { return x.trim(); })) linhas.push(linha);
    return linhas;
  }

  $('#g-csv').addEventListener('change', function (e) {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const leitor = new FileReader();
    leitor.onload = function () {
      let texto = leitor.result;
      if (texto.indexOf('�') >= 0) { // não era UTF-8: relê como Latin-1 (Excel brasileiro)
        lerArquivoLocal(f).then(importarCsv);
      } else importarCsv(texto);
    };
    leitor.readAsText(f, 'UTF-8');
  });

  function importarCsv(texto) {
    const linhas = parseCsv(texto);
    if (!linhas.length) return;
    const cab = linhas[0].map(function (h) { return U.semAcento(h).trim().toLowerCase().replace(/[\s/-]+/g, '_'); });
    const idx = function (nomes) { for (const n of nomes) { const i = cab.indexOf(n); if (i >= 0) return i; } return -1; };
    const mapa = {
      forma: idx(['forma', 'forma_pagamento', 'tipo']), nome: idx(['nome', 'favorecido', 'fornecedor']),
      inscricao: idx(['cpf_cnpj', 'cnpj_cpf', 'cpf', 'cnpj', 'documento', 'inscricao']), banco: idx(['banco', 'cod_banco']),
      agencia: idx(['agencia']), dvAgencia: idx(['dv_agencia', 'digito_agencia']), conta: idx(['conta', 'conta_corrente']),
      dvConta: idx(['dv_conta', 'digito_conta', 'dv']), chave: idx(['chave_pix', 'chave', 'pix']), valor: idx(['valor', 'valor_pagamento']),
      data: idx(['data', 'data_pagamento', 'vencimento']), seuNumero: idx(['seu_numero', 'documento_empresa', 'nf', 'nota']),
      finalidadeTed: idx(['finalidade_ted', 'finalidade'])
    };
    if (mapa.nome < 0 || mapa.valor < 0) {
      $('#g-saida').innerHTML = '<div class="saida erro"><h3>CSV sem as colunas necessárias</h3><p>O arquivo precisa ter, no mínimo, as colunas <b>nome</b> e <b>valor</b>. Baixe o modelo CSV para ver o formato.</p></div>';
      return;
    }
    let n = 0;
    linhas.slice(1).forEach(function (l) {
      const p = {};
      Object.keys(mapa).forEach(function (k) { if (mapa[k] >= 0) p[k] = (l[mapa[k]] || '').trim(); });
      p.forma = String(p.forma || 'TED').toUpperCase().replace(/\s+/g, '_');
      if (p.forma === 'PIX') p.forma = p.chave ? 'PIX_CHAVE' : 'PIX_DADOS';
      adicionar(p);
      n++;
    });
    salvarGerador();
    $('#g-saida').innerHTML = '<div class="saida"><h3>' + n + ' pagamento(s) importado(s)</h3><p class="dica">Confira a tabela e clique em Gerar remessa.</p></div>';
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    salvarGerador();
    const emp = lerEmpresa();
    const pags = lerPagamentos();
    $$('tr', corpo).forEach(function (tr) { tr.classList.remove('linha-erro'); });
    let res;
    try {
      res = C.gerarRemessa({
        empresa: emp,
        arquivo: { nsa: emp.nsa || 1, tipoServico: emp.tipoServico, versaoArquivo: emp.versaoArquivo, versaoLote: emp.versaoLote, mensagem: emp.mensagem },
        pagamentos: pags
      });
    } catch (err) {
      const det = err.detalhes || [{ msg: err.message }];
      det.forEach(function (d) { if (d.item) { const tr = corpo.children[d.item - 1]; if (tr) tr.classList.add('linha-erro'); } });
      $('#g-saida').innerHTML = '<div class="saida erro"><h3>' + esc(err.message) + '</h3><ul>' +
        det.map(function (d) { return '<li>' + (d.item ? '<b>Pagamento ' + d.item + ':</b> ' : '') + esc(d.msg) + '</li>'; }).join('') + '</ul></div>';
      $('#g-saida').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    const nome = 'remessa_' + res.linhas[0].slice(0, 3) + '_' + carimbo() + '.rem';
    const total = res.lotes.reduce(function (s, l) { return s + l.valor; }, 0);
    $('#g-saida').innerHTML = '<div class="saida"><h3>Remessa gerada: ' + res.linhas.length + ' linhas, ' + res.lotes.length + ' lote(s), ' + esc(U.formatarMoeda(total)) + '</h3>' +
      '<ul>' + res.lotes.map(function (l) { return '<li>Lote ' + l.numero + ' · ' + esc(l.formaLancamento + ' ' + l.descricao) + ': ' + l.quantidade + ' pagamento(s), ' + esc(U.formatarMoeda(l.valor)) + '</li>'; }).join('') + '</ul>' +
      '<div class="barra"><button class="btn primario" id="g-baixar">Baixar ' + esc(nome) + '</button>' +
      '<button class="btn" id="g-abrir">Abrir no leitor</button><button class="btn" id="g-retorno">Simular retorno desta remessa</button></div>' +
      '<pre class="previa">' + esc(res.linhas.join('\n')) + '</pre></div>';
    $('#g-baixar').addEventListener('click', function () { baixar(nome, res.texto); });
    $('#g-abrir').addEventListener('click', function () { carregarTexto(res.texto, nome); });
    $('#g-retorno').addEventListener('click', function () { definirOrigemRetorno(res.texto, nome); abrirAba('retorno'); });
    $('#g-saida').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  // Restaura o que estava preenchido
  (function () {
    const s = armazenamento.ler('cnab240.gerador');
    if (s && s.empresa) preencherEmpresa(s.empresa);
    if (s && s.pagamentos && s.pagamentos.length) s.pagamentos.forEach(adicionar);
    else {
      const amanha = new Date(); amanha.setDate(amanha.getDate() + 1);
      adicionar({ forma: 'TED', data: hojeISO(amanha) });
    }
  })();

  // ---------------------------------------------------------------------------
  // SIMULADOR DE RETORNO
  // ---------------------------------------------------------------------------
  const ret = { texto: null, nome: '', arquivo: null };
  const codigos = Object.keys(C.ocorrencias);

  function opcoesOcorrencia(sel) {
    return codigos.map(function (cd) {
      return '<option value="' + cd + '"' + (cd === sel ? ' selected' : '') + '>' + cd + ' · ' + esc(C.ocorrencias[cd]) + '</option>';
    }).join('');
  }
  $('#r-codigo').innerHTML = opcoesOcorrencia('AN');

  function definirOrigemRetorno(texto, nome) {
    const a = C.lerArquivo(texto);
    if (a.resumo.tipoArquivo !== 'remessa') {
      $('#r-origem').textContent = 'Esse arquivo não é uma remessa (posição 143 do header deve ser 1).';
      $('#r-cenario').disabled = true;
      return;
    }
    ret.texto = texto; ret.nome = nome; ret.arquivo = a;
    $('#r-origem').textContent = nome + ': ' + a.resumo.qtdPagamentos + ' pagamento(s), ' + U.formatarMoeda(a.resumo.valorTotal) +
      (a.resumo.erros ? ' · atenção: ' + a.resumo.erros + ' erro(s) de validação' : '');
    $('#r-cenario').disabled = false;
    $('#r-saida').innerHTML = '';
    aplicarCenario();
  }

  $('#r-usar-leitor').addEventListener('click', function () {
    if (!estado.texto) { $('#r-origem').textContent = 'Abra uma remessa na aba Ler arquivo primeiro.'; return; }
    definirOrigemRetorno(estado.texto, estado.nome);
  });
  $('#r-arquivo').addEventListener('change', function (e) {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) lerArquivoLocal(f).then(function (t) { definirOrigemRetorno(t, f.name); });
  });

  function aplicarCenario() {
    if (!ret.arquivo) return;
    const modo = $('input[name="r-modo"]:checked').value;
    const sim = C.simularRetorno(ret.texto, { modo: modo, codigo: $('#r-codigo').value, percentual: +$('#r-pct').value || 0, semente: Date.now() });
    let h = '<thead><tr><th>Linha</th><th>Favorecido</th><th class="num">Valor</th><th>Ocorrência no retorno</th></tr></thead><tbody>';
    sim.resultado.forEach(function (r) {
      h += '<tr><td>' + r.linha + '</td><td>' + esc(r.nome) + '</td><td class="num">' + esc(U.formatarMoeda(r.valor)) + '</td>' +
        '<td><select data-linha="' + r.linha + '">' + opcoesOcorrencia(r.codigo) + '</select></td></tr>';
    });
    h += '</tbody>';
    $('#r-tabela').innerHTML = h;
  }
  $('#r-aplicar').addEventListener('click', aplicarCenario);
  $$('input[name="r-modo"]').forEach(function (r) { r.addEventListener('change', aplicarCenario); });
  $('#r-codigo').addEventListener('change', function () { $('input[name="r-modo"][value="rejeitar"]').checked = true; aplicarCenario(); });

  $('#r-gerar').addEventListener('click', function () {
    if (!ret.texto) return;
    const porLinha = {};
    $$('#r-tabela select[data-linha]').forEach(function (s) { porLinha[s.dataset.linha] = s.value; });
    const sim = C.simularRetorno(ret.texto, { porLinha: porLinha });
    const nome = ret.nome.replace(/\.(rem|txt|rem\.txt)$/i, '') + '_retorno.ret';
    const ok = sim.resultado.filter(function (r) { return r.codigo === '00' || r.codigo === '03'; }).length;
    $('#r-saida').innerHTML = '<div class="saida"><h3>Retorno gerado: ' + ok + ' efetivado(s), ' + (sim.resultado.length - ok) + ' com outra ocorrência</h3>' +
      '<div class="barra"><button class="btn primario" id="r-baixar">Baixar ' + esc(nome) + '</button><button class="btn" id="r-abrir">Abrir no leitor</button></div>' +
      '<pre class="previa">' + esc(sim.linhas.join('\n')) + '</pre></div>';
    $('#r-baixar').addEventListener('click', function () { baixar(nome, sim.texto); });
    $('#r-abrir').addEventListener('click', function () { carregarTexto(sim.texto, nome); });
  });
})();
