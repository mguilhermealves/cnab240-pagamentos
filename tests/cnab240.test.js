// Testes do núcleo. Rode com: npm test  (ou: node --test tests/)
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/cnab240.js');

const DATA_PGTO = new Date(2027, 0, 15);
const DATA_ARQ = new Date(2026, 11, 11, 10, 30, 0);

function remessaExemplo() {
  const cfg = C.exemplo(42, DATA_PGTO);
  cfg.arquivo.data = DATA_ARQ;
  return C.gerarRemessa(cfg);
}

function trocar(linha, pos, texto) {
  return linha.slice(0, pos - 1) + texto + linha.slice(pos - 1 + texto.length);
}

test('layouts cobrem exatamente as 240 posições', () => {
  for (const [id, lay] of Object.entries(C.layouts)) {
    assert.equal(lay.campos[0].s, 1, id);
    assert.equal(lay.campos[lay.campos.length - 1].e, 240, id);
  }
});

test('remessa gerada tem linhas de 240 posições e passa na validação sem erros', () => {
  const r = remessaExemplo();
  r.linhas.forEach((l) => assert.equal(l.length, 240));
  const a = C.lerArquivo(r.texto);
  assert.equal(a.resumo.tipoArquivo, 'remessa');
  assert.equal(a.resumo.erros, 0, JSON.stringify(a.problemas, null, 1));
  assert.equal(a.resumo.avisos, 0, JSON.stringify(a.problemas, null, 1));
  assert.equal(a.resumo.qtdPagamentos, 8);
  assert.equal(a.resumo.qtdLotes, 3);
});

test('lotes agrupados por forma de lançamento com câmara correta', () => {
  const a = C.lerArquivo(remessaExemplo().texto);
  const formas = a.lotes.map((l) => l.formaLancamento).sort();
  assert.deepEqual(formas, ['01', '41', '45']);
  a.pagamentos.forEach((p) => {
    const esperado = { '01': '000', '41': '018', '45': '009' }[p.formaLancamento];
    assert.equal(p.camara, esperado);
  });
});

test('posições do header de arquivo', () => {
  const l = remessaExemplo().linhas[0];
  assert.equal(l.slice(0, 3), '341');
  assert.equal(l.slice(3, 7), '0000');
  assert.equal(l[7], '0');
  assert.equal(l[142], '1');
  assert.equal(l.slice(143, 151), '11122026');
  assert.equal(l.slice(151, 157), '103000');
  assert.equal(l.slice(163, 166), '103');
});

test('posições do segmento A', () => {
  const r = remessaExemplo();
  const a = r.linhas.find((l) => l[13] === 'A');
  assert.equal(a.slice(8, 13), '00001');
  assert.equal(a.slice(93, 101), '15012027');
  assert.equal(a.slice(101, 104), 'BRL');
  assert.match(a.slice(119, 134), /^\d{15}$/);
  assert.equal(a.slice(230, 240), ' '.repeat(10));
});

test('trailers somam corretamente', () => {
  const r = remessaExemplo();
  const a = C.lerArquivo(r.texto);
  a.lotes.forEach((lote) => {
    const soma = lote.pagamentos.reduce((s, p) => s + p.valor, 0);
    assert.equal(lote.trailer.valores.somaValores, soma);
    assert.equal(parseInt(lote.trailer.valores.qtdRegistros, 10), lote.detalhes.length + 2);
  });
  const t = a.linhas[a.linhas.length - 1].valores;
  assert.equal(parseInt(t.qtdRegistros, 10), r.linhas.length);
  assert.equal(parseInt(t.qtdLotes, 10), 3);
});

test('detecta valor alterado (soma do trailer não bate)', () => {
  const r = remessaExemplo();
  const linhas = r.linhas.slice();
  const i = linhas.findIndex((l) => l[13] === 'A');
  linhas[i] = trocar(linhas[i], 120, '000000000000001');
  const a = C.lerArquivo(linhas.join('\r\n'));
  assert.ok(a.problemas.some((p) => p.campo === 'somaValores' && p.nivel === 'erro'));
});

test('detecta linha com tamanho errado, campo numérico com letra e data inválida', () => {
  const linhas = remessaExemplo().linhas.slice();
  const i = linhas.findIndex((l) => l[13] === 'A');
  linhas[i] = trocar(linhas[i], 24, '12A45');
  linhas[i] = trocar(linhas[i], 94, '31022027');
  linhas[1] = linhas[1].slice(0, 239);
  const a = C.lerArquivo(linhas.join('\n'));
  const msgs = a.problemas.map((p) => p.msg).join(' | ');
  assert.match(msgs, /239 posições/);
  assert.ok(a.problemas.some((p) => p.campo === 'agenciaFavorecido'));
  assert.ok(a.problemas.some((p) => p.campo === 'dataPagamento'));
});

test('detecta sequencial fora de ordem e registro fora de lugar', () => {
  const linhas = remessaExemplo().linhas.slice();
  linhas[3] = trocar(linhas[3], 9, '00009');
  linhas.splice(1, 0, linhas[linhas.length - 2]); // trailer de lote antes do header de lote
  const a = C.lerArquivo(linhas.join('\n'));
  assert.ok(a.problemas.some((p) => p.campo === 'sequencial'));
  assert.ok(a.problemas.some((p) => /fora de ordem/.test(p.msg)));
});

test('aceita arquivo sem quebras de linha (blocos de 240)', () => {
  const r = remessaExemplo();
  const a = C.lerArquivo(r.linhas.join(''));
  assert.equal(a.linhas.length, r.linhas.length);
  assert.equal(a.resumo.erros, 0);
});

test('simulação de retorno: todos efetivados', () => {
  const sim = C.simularRetorno(remessaExemplo().texto, { modo: 'sucesso', data: DATA_ARQ });
  const a = C.lerArquivo(sim.texto);
  assert.equal(a.resumo.tipoArquivo, 'retorno');
  assert.equal(a.resumo.erros, 0, JSON.stringify(a.problemas, null, 1));
  assert.equal(a.resumo.porStatus.efetivado.qtd, 8);
  a.pagamentos.forEach((p) => {
    assert.equal(p.valorReal, p.valor);
    assert.equal(p.dataReal, p.data);
    assert.match(p.nossoNumero, /^SIM\d{12}$/);
  });
});

test('simulação de retorno: rejeição por linha tem prioridade', () => {
  const r = remessaExemplo();
  const a0 = C.lerArquivo(r.texto);
  const alvo = a0.pagamentos[2].linha;
  const sim = C.simularRetorno(r.texto, { modo: 'sucesso', porLinha: { [alvo]: 'AN' } });
  const a = C.lerArquivo(sim.texto);
  const p = a.pagamentos.find((x) => x.linha === alvo);
  assert.equal(p.status, 'rejeitado');
  assert.deepEqual(p.ocorrencias, ['AN']);
  assert.equal(p.valorReal, 0);
  assert.equal(a.resumo.porStatus.efetivado.qtd, 7);
});

test('simulação aleatória é reproduzível com a mesma semente', () => {
  const t = remessaExemplo().texto;
  const a = C.simularRetorno(t, { modo: 'aleatorio', percentual: 50, semente: 99, data: DATA_ARQ });
  const b = C.simularRetorno(t, { modo: 'aleatorio', percentual: 50, semente: 99, data: DATA_ARQ });
  assert.equal(a.texto, b.texto);
});

test('simular retorno de um retorno gera erro', () => {
  const sim = C.simularRetorno(remessaExemplo().texto);
  assert.throws(() => C.simularRetorno(sim.texto), /não é uma remessa/);
});

test('gerador recusa pagamentos inválidos com mensagens por item', () => {
  const cfg = C.exemplo(1, DATA_PGTO);
  cfg.pagamentos[0].valor = '0';
  cfg.pagamentos[1].inscricao = '12345678900';
  cfg.pagamentos.push({ forma: 'CC', nome: 'Outro banco', inscricao: '52998224725', banco: '001', agencia: '1', conta: '2', valor: '10', data: DATA_PGTO });
  try {
    C.gerarRemessa(cfg);
    assert.fail('deveria lançar erro');
  } catch (e) {
    const itens = e.detalhes.map((d) => d.item);
    assert.ok(itens.includes(1));
    assert.ok(itens.includes(2));
    assert.ok(itens.includes(9));
  }
});

test('segmento B PIX leva forma de iniciação e chave normalizada', () => {
  const cfg = C.exemplo(5, DATA_PGTO);
  cfg.pagamentos = [{ forma: 'PIX_CHAVE', nome: 'Fulano', inscricao: '52998224725', chave: 'Fulano@Exemplo.com', valor: '12,34', data: DATA_PGTO }];
  const r = C.gerarRemessa(cfg);
  const b = r.linhas.find((l) => l[13] === 'B');
  assert.equal(b.slice(14, 17).trim(), '02');
  assert.equal(b.slice(127, 226).trim(), 'fulano@exemplo.com');
  const a = r.linhas.find((l) => l[13] === 'A');
  assert.equal(a.slice(17, 20), '009');
  assert.equal(a.slice(119, 134), '000000000001234');
});

test('utilitários', () => {
  assert.equal(C.util.parseValor('1.234,56'), 123456);
  assert.equal(C.util.parseValor('1234.5'), 123450);
  assert.equal(C.util.parseValor(10), 1000);
  assert.ok(C.util.cpfValido('529.982.247-25'));
  assert.ok(!C.util.cpfValido('11111111111'));
  assert.ok(C.util.cnpjValido('11.222.333/0001-81'));
  assert.ok(!C.util.cnpjValido('11222333000182'));
  assert.equal(C.util.formatarMoeda(123456789), 'R$ 1.234.567,89');
  assert.equal(C.util.inferirTipoChave('+5511999998888'), '01');
  assert.equal(C.util.inferirTipoChave('a@b.com'), '02');
  assert.equal(C.util.inferirTipoChave('52998224725'), '03');
  assert.equal(C.util.inferirTipoChave('123e4567-e89b-42d3-a456-426614174000'), '04');
  assert.equal(C.util.semAcento('Ação Çedilha'), 'Acao Cedilha');
});
