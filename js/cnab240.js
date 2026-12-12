/*!
 * cnab240.js — leitura, validação e geração de arquivos CNAB 240 (FEBRABAN)
 * para pagamento de fornecedores (segmentos A e B, inclusive PIX).
 *
 * Funciona no navegador (window.CNAB240) e no Node.js (require).
 * Licença MIT.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CNAB240 = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Utilitários
  // ---------------------------------------------------------------------------

  function semAcento(s) {
    return String(s == null ? '' : s)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\x20-\x7E]/g, ' ');
  }

  function soDigitos(s) {
    return String(s == null ? '' : s).replace(/\D/g, '');
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  /** Converte Date, "dd/mm/aaaa", "aaaa-mm-dd" ou "ddmmaaaa" em "ddmmaaaa". */
  function formatarData(v) {
    if (v instanceof Date) {
      if (isNaN(v)) throw new Error('Data inválida');
      return pad2(v.getDate()) + pad2(v.getMonth() + 1) + v.getFullYear();
    }
    const s = String(v).trim();
    let m;
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[3] + m[2] + m[1];
    if ((m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/))) return m[1] + m[2] + m[3];
    if (/^\d{8}$/.test(s)) return s;
    throw new Error('Data inválida: "' + s + '" (use dd/mm/aaaa)');
  }

  function formatarHora(v) {
    if (v instanceof Date) return pad2(v.getHours()) + pad2(v.getMinutes()) + pad2(v.getSeconds());
    const d = soDigitos(v);
    if (d.length !== 6) throw new Error('Hora inválida: "' + v + '" (use hh:mm:ss)');
    return d;
  }

  function dataValida(ddmmaaaa) {
    if (!/^\d{8}$/.test(ddmmaaaa)) return false;
    const d = +ddmmaaaa.slice(0, 2), m = +ddmmaaaa.slice(2, 4), a = +ddmmaaaa.slice(4);
    const dt = new Date(a, m - 1, d);
    return dt.getFullYear() === a && dt.getMonth() === m - 1 && dt.getDate() === d && a >= 1900;
  }

  function horaValida(hhmmss) {
    if (!/^\d{6}$/.test(hhmmss)) return false;
    return +hhmmss.slice(0, 2) < 24 && +hhmmss.slice(2, 4) < 60 && +hhmmss.slice(4) < 60;
  }

  function dataTexto(ddmmaaaa) {
    return ddmmaaaa.slice(0, 2) + '/' + ddmmaaaa.slice(2, 4) + '/' + ddmmaaaa.slice(4);
  }

  /** Formata um inteiro (unidades mínimas) com `dec` casas decimais no padrão brasileiro. */
  function formatarNumero(inteiro, dec) {
    const neg = inteiro < 0;
    let s = String(Math.abs(inteiro)).padStart(dec + 1, '0');
    const int = s.slice(0, s.length - dec), fr = dec ? s.slice(-dec) : '';
    const milhar = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (neg ? '-' : '') + milhar + (dec ? ',' + fr : '');
  }

  function formatarMoeda(centavos) { return 'R$ ' + formatarNumero(centavos, 2); }

  /** "1.234,56" | "1234.56" | 1234.56 -> 123456 (centavos) */
  function parseValor(v) {
    if (typeof v === 'number') {
      if (!isFinite(v)) throw new Error('Valor inválido');
      return Math.round(v * 100);
    }
    let s = String(v == null ? '' : v).replace(/R\$|\s/g, '');
    if (s === '') throw new Error('Valor não informado');
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error('Valor inválido: "' + v + '"');
    return Math.round(parseFloat(s) * 100);
  }

  function cpfValido(c) {
    c = soDigitos(c);
    if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
    for (let t = 9; t < 11; t++) {
      let s = 0;
      for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i);
      if (+c[t] !== ((10 * s) % 11) % 10) return false;
    }
    return true;
  }

  function cnpjValido(c) {
    c = soDigitos(c);
    if (!/^\d{14}$/.test(c) || /^(\d)\1{13}$/.test(c)) return false;
    const calc = function (n) {
      let s = 0, p = n - 7;
      for (let i = 0; i < n; i++) { s += +c[i] * p--; if (p < 2) p = 9; }
      const r = s % 11;
      return r < 2 ? 0 : 11 - r;
    };
    return calc(12) === +c[12] && calc(13) === +c[13];
  }

  function tipoInscricaoPorDocumento(doc) {
    const d = soDigitos(doc);
    if (d.length === 11) return '1';
    if (d.length === 14) return '2';
    return '';
  }

  /** Gerador pseudoaleatório determinístico (mulberry32). */
  function prng(semente) {
    let a = (typeof semente === 'number' ? semente : hashTexto(String(semente))) >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashTexto(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  // ---------------------------------------------------------------------------
  // Tabelas de domínio
  // ---------------------------------------------------------------------------

  const BANCOS = {
    '001': 'BANCO DO BRASIL', '033': 'SANTANDER', '041': 'BANRISUL', '070': 'BRB',
    '077': 'BANCO INTER', '104': 'CAIXA ECONOMICA FEDERAL', '136': 'UNICRED',
    '208': 'BTG PACTUAL', '212': 'BANCO ORIGINAL', '237': 'BRADESCO', '260': 'NU PAGAMENTOS',
    '290': 'PAGSEGURO', '323': 'MERCADO PAGO', '336': 'C6 BANK', '341': 'ITAU UNIBANCO',
    '389': 'MERCANTIL DO BRASIL', '422': 'SAFRA', '633': 'RENDIMENTO', '655': 'VOTORANTIM',
    '707': 'DAYCOVAL', '745': 'CITIBANK', '748': 'SICREDI', '756': 'SICOOB'
  };

  const DOM = {
    tipoInscricao: { '0': 'Isento / não informado', '1': 'CPF', '2': 'CNPJ', '3': 'PIS/PASEP', '9': 'Outros' },
    remessaRetorno: { '1': 'Remessa (cliente → banco)', '2': 'Retorno (banco → cliente)' },
    operacao: { 'C': 'Lançamento a crédito', 'D': 'Lançamento a débito' },
    tipoServico: {
      '01': 'Cobrança', '03': 'Boleto de pagamento eletrônico', '10': 'Pagamento de dividendos',
      '20': 'Pagamento a fornecedores', '22': 'Pagamento de contas, tributos e impostos',
      '30': 'Pagamento de salários', '50': 'Pagamento de sinistros segurados',
      '60': 'Pagamento de despesas de viajante em trânsito', '70': 'Pagamento autorizado',
      '75': 'Pagamento a credenciados', '80': 'Pagamento a representantes / vendedores',
      '90': 'Pagamento de benefícios', '98': 'Pagamentos diversos'
    },
    formaLancamento: {
      '01': 'Crédito em conta corrente / salário', '02': 'Cheque pagamento / administrativo',
      '03': 'DOC / TED', '04': 'Cartão salário', '05': 'Crédito em conta poupança',
      '10': 'OP à disposição', '11': 'Pagamento de contas e tributos com código de barras',
      '16': 'Tributo — DARF normal', '17': 'Tributo — GPS', '18': 'Tributo — DARF Simples',
      '30': 'Liquidação de títulos do próprio banco', '31': 'Pagamento de títulos de outros bancos',
      '41': 'TED — outra titularidade', '43': 'TED — mesma titularidade',
      '45': 'PIX — transferência', '47': 'PIX — QR Code', '50': 'Débito em conta corrente'
    },
    formaPagServico: { '01': 'Débito em conta corrente', '02': 'Débito empréstimo / financiamento', '03': 'Débito cartão de crédito' },
    tipoMovimento: { '0': 'Inclusão', '1': 'Consulta', '3': 'Estorno', '5': 'Alteração', '7': 'Liquidação', '9': 'Exclusão' },
    codigoInstrucao: {
      '00': 'Inclusão de registro detalhe liberado', '09': 'Inclusão de registro detalhe bloqueado',
      '10': 'Alteração do pagamento liberado para bloqueado', '11': 'Alteração do pagamento bloqueado para liberado',
      '17': 'Alteração do valor do título', '19': 'Alteração da data de pagamento',
      '23': 'Pagamento direto ao fornecedor — baixar', '25': 'Manutenção em carteira — não pagar',
      '27': 'Retirada de carteira — não pagar', '33': 'Estorno por devolução da câmara centralizadora',
      '40': 'Alegação do pagador', '99': 'Exclusão do registro de detalhe incluído anteriormente'
    },
    camara: {
      '000': 'Crédito em conta (mesmo banco)', '009': 'PIX (SPI)', '018': 'TED (STR / CIP)',
      '700': 'DOC (COMPE)', '988': 'TED (STR / CIP) com ISPB'
    },
    tipoMoeda: { 'BRL': 'Real', 'REA': 'Real (código antigo)', 'USD': 'Dólar americano', 'EUR': 'Euro' },
    aviso: {
      '0': 'Não emite aviso', '2': 'Aviso somente ao remetente', '5': 'Aviso somente ao favorecido',
      '6': 'Aviso ao remetente e ao favorecido', '7': 'Aviso ao favorecido e 2 vias ao remetente'
    },
    formaIniciacao: {
      '01': 'Chave PIX — telefone', '02': 'Chave PIX — e-mail', '03': 'Chave PIX — CPF/CNPJ',
      '04': 'Chave PIX — aleatória', '05': 'Dados bancários'
    }
  };

  /** Códigos de ocorrência do retorno (posições 231-240, até 5 códigos de 2 caracteres). */
  const OCORRENCIAS = {
    '00': 'Crédito ou débito efetivado',
    '01': 'Insuficiência de fundos — débito não efetuado',
    '02': 'Crédito ou débito cancelado pelo pagador/credor',
    '03': 'Débito autorizado pela agência — efetuado',
    'AA': 'Controle inválido',
    'AB': 'Tipo de operação inválido',
    'AC': 'Tipo de serviço inválido',
    'AD': 'Forma de lançamento inválida',
    'AE': 'Tipo/número de inscrição inválido',
    'AF': 'Código de convênio inválido',
    'AG': 'Agência/conta corrente/DV inválido',
    'AH': 'Nº sequencial do registro no lote inválido',
    'AI': 'Código de segmento de detalhe inválido',
    'AJ': 'Tipo de movimento inválido',
    'AK': 'Código da câmara de compensação do favorecido inválido',
    'AL': 'Código do banco do favorecido inválido',
    'AM': 'Agência mantenedora da conta do favorecido inválida',
    'AN': 'Conta corrente/DV do favorecido inválido',
    'AO': 'Nome do favorecido não informado',
    'AP': 'Data do lançamento inválida',
    'AQ': 'Tipo/quantidade da moeda inválido',
    'AR': 'Valor do lançamento inválido',
    'AS': 'Aviso ao favorecido — identificação inválida',
    'AT': 'Tipo/número de inscrição do favorecido inválido',
    'AU': 'Logradouro do favorecido não informado',
    'AV': 'Nº do local do favorecido não informado',
    'AW': 'Cidade do favorecido não informada',
    'AX': 'CEP/complemento do favorecido inválido',
    'AY': 'Sigla do estado do favorecido inválida',
    'AZ': 'Código/nome do banco depositário inválido',
    'BA': 'Código/nome da agência depositária não informado',
    'BB': 'Seu número inválido',
    'BC': 'Nosso número inválido',
    'BD': 'Inclusão efetuada com sucesso',
    'BE': 'Alteração efetuada com sucesso',
    'BF': 'Exclusão efetuada com sucesso',
    'BG': 'Agência/conta impedida legalmente',
    'HA': 'Lote não aceito',
    'HB': 'Inscrição da empresa inválida para o contrato',
    'HC': 'Convênio com a empresa inexistente/inválido para o contrato',
    'HD': 'Agência/conta corrente da empresa inexistente/inválida para o contrato',
    'HE': 'Tipo de serviço inválido para o contrato',
    'HF': 'Conta corrente da empresa com saldo insuficiente',
    'HG': 'Lote de serviço fora de sequência',
    'HH': 'Lote de serviço inválido',
    'HI': 'Arquivo não aceito',
    'HJ': 'Tipo de registro inválido',
    'HK': 'Código remessa/retorno inválido',
    'HL': 'Versão de layout inválida',
    'TA': 'Lote não aceito — totais do lote com diferença',
    'PA': 'PIX não efetivado',
    'PJ': 'Chave PIX não cadastrada no DICT',
    'PM': 'Chave PIX inválida',
    'PN': 'Chave PIX não informada'
  };

  const OCORRENCIAS_SUCESSO = ['00', '03'];
  const OCORRENCIAS_AGENDADO = ['BD', 'BE'];

  // ---------------------------------------------------------------------------
  // Layouts (posições inclusivas, contadas a partir de 1)
  //   tipo: N numérico | A alfanumérico | B brancos (uso FEBRABAN) | D data ddmmaaaa
  //         H hora hhmmss | V valor numérico com `dec` casas decimais implícitas
  // ---------------------------------------------------------------------------

  function c(s, e, id, nome, tipo, extra) {
    const o = { s: s, e: e, id: id, nome: nome, tipo: tipo };
    if (extra) for (const k in extra) o[k] = extra[k];
    return o;
  }

  function controle(registro, loteFixo) {
    return [
      c(1, 3, 'banco', 'Código do banco na compensação', 'N'),
      c(4, 7, 'lote', 'Lote de serviço', 'N', loteFixo ? { fixo: loteFixo } : null),
      c(8, 8, 'registro', 'Tipo de registro', 'N', { fixo: registro })
    ];
  }

  function contaEmpresa() {
    return [
      c(18, 18, 'tipoInscricao', 'Tipo de inscrição da empresa', 'N', { dominio: 'tipoInscricao' }),
      c(19, 32, 'inscricao', 'Número de inscrição da empresa (CPF/CNPJ)', 'N', { documento: 'tipoInscricao' }),
      c(33, 52, 'convenio', 'Código do convênio no banco', 'A'),
      c(53, 57, 'agencia', 'Agência mantenedora da conta', 'N'),
      c(58, 58, 'dvAgencia', 'Dígito verificador da agência', 'A'),
      c(59, 70, 'conta', 'Número da conta corrente', 'N'),
      c(71, 71, 'dvConta', 'Dígito verificador da conta', 'A'),
      c(72, 72, 'dvAgConta', 'Dígito verificador da agência/conta', 'A'),
      c(73, 102, 'nomeEmpresa', 'Nome da empresa', 'A', { obrigatorio: true })
    ];
  }

  const L = {};

  L.headerArquivo = {
    id: 'headerArquivo', registro: '0', nome: 'Header de arquivo', curto: 'Header arquivo',
    campos: [].concat(controle('0', '0000'), [
      c(9, 17, 'cnab1', 'Uso exclusivo FEBRABAN/CNAB', 'B'),
    ], contaEmpresa(), [
      c(103, 132, 'nomeBanco', 'Nome do banco', 'A'),
      c(133, 142, 'cnab2', 'Uso exclusivo FEBRABAN/CNAB', 'B'),
      c(143, 143, 'codigoRemessaRetorno', 'Código remessa/retorno', 'N', { dominio: 'remessaRetorno' }),
      c(144, 151, 'dataGeracao', 'Data de geração do arquivo', 'D'),
      c(152, 157, 'horaGeracao', 'Hora de geração do arquivo', 'H'),
      c(158, 163, 'nsa', 'Número sequencial do arquivo (NSA)', 'N'),
      c(164, 166, 'versaoLayout', 'Nº da versão do layout do arquivo', 'N'),
      c(167, 171, 'densidade', 'Densidade de gravação do arquivo', 'N', { opcional: true }),
      c(172, 191, 'reservadoBanco', 'Para uso reservado do banco', 'A'),
      c(192, 211, 'reservadoEmpresa', 'Para uso reservado da empresa', 'A'),
      c(212, 240, 'cnab3', 'Uso exclusivo FEBRABAN/CNAB', 'B')
    ])
  };

  L.headerLote = {
    id: 'headerLote', registro: '1', nome: 'Header de lote', curto: 'Header lote',
    campos: [].concat(controle('1'), [
      c(9, 9, 'operacao', 'Tipo da operação', 'A', { dominio: 'operacao' }),
      c(10, 11, 'tipoServico', 'Tipo do serviço', 'N', { dominio: 'tipoServico' }),
      c(12, 13, 'formaLancamento', 'Forma de lançamento', 'N', { dominio: 'formaLancamento' }),
      c(14, 16, 'versaoLote', 'Nº da versão do layout do lote', 'N'),
      c(17, 17, 'cnab1', 'Uso exclusivo FEBRABAN/CNAB', 'B')
    ], contaEmpresa(), [
      c(103, 142, 'mensagem', 'Mensagem', 'A'),
      c(143, 172, 'logradouro', 'Endereço da empresa — logradouro', 'A'),
      c(173, 177, 'numero', 'Endereço da empresa — número', 'N', { opcional: true }),
      c(178, 192, 'complemento', 'Endereço da empresa — complemento', 'A'),
      c(193, 212, 'cidade', 'Endereço da empresa — cidade', 'A'),
      c(213, 217, 'cep', 'CEP', 'N', { opcional: true }),
      c(218, 220, 'complementoCep', 'Complemento do CEP', 'A'),
      c(221, 222, 'uf', 'Sigla do estado', 'A'),
      c(223, 224, 'formaPagServico', 'Indicativo da forma de pagamento do serviço', 'N', { dominio: 'formaPagServico', opcional: true }),
      c(225, 230, 'cnab2', 'Uso exclusivo FEBRABAN/CNAB', 'B'),
      c(231, 240, 'ocorrencias', 'Códigos das ocorrências para retorno', 'A', { ocorrencias: true })
    ])
  };

  function detalheInicio(segmento) {
    return [].concat(controle('3'), [
      c(9, 13, 'sequencial', 'Nº sequencial do registro no lote', 'N'),
      c(14, 14, 'segmento', 'Código do segmento do registro detalhe', 'A', { fixo: segmento })
    ]);
  }

  L.segmentoA = {
    id: 'segmentoA', registro: '3', segmento: 'A', nome: 'Detalhe — Segmento A (pagamento)', curto: 'Segmento A',
    campos: [].concat(detalheInicio('A'), [
      c(15, 15, 'tipoMovimento', 'Tipo de movimento', 'N', { dominio: 'tipoMovimento' }),
      c(16, 17, 'codigoInstrucao', 'Código da instrução para movimento', 'N', { dominio: 'codigoInstrucao' }),
      c(18, 20, 'camara', 'Código da câmara centralizadora', 'N', { dominio: 'camara' }),
      c(21, 23, 'bancoFavorecido', 'Código do banco do favorecido', 'N'),
      c(24, 28, 'agenciaFavorecido', 'Agência mantenedora da conta do favorecido', 'N'),
      c(29, 29, 'dvAgenciaFavorecido', 'Dígito verificador da agência', 'A'),
      c(30, 41, 'contaFavorecido', 'Número da conta corrente do favorecido', 'N'),
      c(42, 42, 'dvContaFavorecido', 'Dígito verificador da conta', 'A'),
      c(43, 43, 'dvAgContaFavorecido', 'Dígito verificador da agência/conta', 'A'),
      c(44, 73, 'nomeFavorecido', 'Nome do favorecido', 'A', { obrigatorio: true }),
      c(74, 93, 'seuNumero', 'Nº do documento atribuído pela empresa (seu número)', 'A'),
      c(94, 101, 'dataPagamento', 'Data do pagamento', 'D'),
      c(102, 104, 'tipoMoeda', 'Tipo da moeda', 'A', { dominio: 'tipoMoeda' }),
      c(105, 119, 'quantidadeMoeda', 'Quantidade da moeda', 'V', { dec: 5 }),
      c(120, 134, 'valorPagamento', 'Valor do pagamento', 'V', { dec: 2 }),
      c(135, 154, 'nossoNumero', 'Nº do documento atribuído pelo banco (nosso número)', 'A'),
      c(155, 162, 'dataReal', 'Data real da efetivação do pagamento', 'D', { opcional: true }),
      c(163, 177, 'valorReal', 'Valor real da efetivação do pagamento', 'V', { dec: 2 }),
      c(178, 217, 'outrasInformacoes', 'Outras informações', 'A'),
      c(218, 219, 'finalidadeDoc', 'Complemento tipo de serviço / finalidade DOC', 'A'),
      c(220, 224, 'finalidadeTed', 'Código finalidade da TED', 'A'),
      c(225, 226, 'finalidadeComplementar', 'Código finalidade complementar', 'A'),
      c(227, 229, 'cnab1', 'Uso exclusivo FEBRABAN/CNAB', 'B'),
      c(230, 230, 'aviso', 'Aviso ao favorecido', 'N', { dominio: 'aviso', opcional: true }),
      c(231, 240, 'ocorrencias', 'Códigos das ocorrências para retorno', 'A', { ocorrencias: true })
    ])
  };

  L.segmentoB = {
    id: 'segmentoB', registro: '3', segmento: 'B', nome: 'Detalhe — Segmento B (dados do favorecido)', curto: 'Segmento B',
    campos: [].concat(detalheInicio('B'), [
      c(15, 17, 'cnab1', 'Uso exclusivo FEBRABAN/CNAB', 'B'),
      c(18, 18, 'tipoInscricao', 'Tipo de inscrição do favorecido', 'N', { dominio: 'tipoInscricao' }),
      c(19, 32, 'inscricao', 'Nº de inscrição do favorecido (CPF/CNPJ)', 'N', { documento: 'tipoInscricao' }),
      c(33, 62, 'logradouro', 'Endereço do favorecido — logradouro', 'A'),
      c(63, 67, 'numero', 'Endereço do favorecido — número', 'N', { opcional: true }),
      c(68, 82, 'complemento', 'Endereço do favorecido — complemento', 'A'),
      c(83, 97, 'bairro', 'Endereço do favorecido — bairro', 'A'),
      c(98, 117, 'cidade', 'Endereço do favorecido — cidade', 'A'),
      c(118, 122, 'cep', 'CEP', 'N', { opcional: true }),
      c(123, 125, 'complementoCep', 'Complemento do CEP', 'A'),
      c(126, 127, 'uf', 'Sigla do estado', 'A'),
      c(128, 135, 'dataVencimento', 'Data do vencimento (nominal)', 'D', { opcional: true }),
      c(136, 150, 'valorDocumento', 'Valor do documento (nominal)', 'V', { dec: 2, opcional: true }),
      c(151, 165, 'valorAbatimento', 'Valor do abatimento', 'V', { dec: 2, opcional: true }),
      c(166, 180, 'valorDesconto', 'Valor do desconto', 'V', { dec: 2, opcional: true }),
      c(181, 195, 'valorMora', 'Valor da mora', 'V', { dec: 2, opcional: true }),
      c(196, 210, 'valorMulta', 'Valor da multa', 'V', { dec: 2, opcional: true }),
      c(211, 225, 'codigoDocFavorecido', 'Código/documento do favorecido', 'A'),
      c(226, 226, 'aviso', 'Aviso ao favorecido', 'N', { dominio: 'aviso', opcional: true }),
      c(227, 232, 'codigoUG', 'Código UG centralizadora (SIAPE)', 'N', { opcional: true }),
      c(233, 240, 'ispb', 'Código ISPB do banco do favorecido', 'N', { opcional: true })
    ])
  };

  L.segmentoBPix = {
    id: 'segmentoBPix', registro: '3', segmento: 'B', nome: 'Detalhe — Segmento B PIX (dados do favorecido)', curto: 'Segmento B (PIX)',
    campos: [].concat(detalheInicio('B'), [
      c(15, 17, 'formaIniciacao', 'Forma de iniciação do PIX', 'A', { dominio: 'formaIniciacao' }),
      c(18, 18, 'tipoInscricao', 'Tipo de inscrição do favorecido', 'N', { dominio: 'tipoInscricao' }),
      c(19, 32, 'inscricao', 'Nº de inscrição do favorecido (CPF/CNPJ)', 'N', { documento: 'tipoInscricao' }),
      c(33, 67, 'txid', 'TXID / identificação da transação', 'A', { preservarCaixa: true }),
      c(68, 127, 'informacao', 'Informação entre usuários', 'A'),
      c(128, 226, 'chavePix', 'Chave PIX', 'A', { preservarCaixa: true }),
      c(227, 232, 'codigoUG', 'Código UG centralizadora (SIAPE)', 'N', { opcional: true }),
      c(233, 240, 'ispb', 'Código ISPB do banco do favorecido', 'N', { opcional: true })
    ])
  };

  L.detalheGenerico = {
    id: 'detalheGenerico', registro: '3', nome: 'Detalhe — segmento não suportado', curto: 'Segmento ?', generico: true,
    campos: [].concat(controle('3'), [
      c(9, 13, 'sequencial', 'Nº sequencial do registro no lote', 'N'),
      c(14, 14, 'segmento', 'Código do segmento do registro detalhe', 'A'),
      c(15, 240, 'conteudo', 'Conteúdo do segmento (não detalhado nesta versão)', 'A')
    ])
  };

  L.trailerLote = {
    id: 'trailerLote', registro: '5', nome: 'Trailer de lote', curto: 'Trailer lote',
    campos: [].concat(controle('5'), [
      c(9, 17, 'cnab1', 'Uso exclusivo FEBRABAN/CNAB', 'B'),
      c(18, 23, 'qtdRegistros', 'Quantidade de registros do lote', 'N'),
      c(24, 41, 'somaValores', 'Somatória dos valores', 'V', { dec: 2 }),
      c(42, 59, 'somaMoedas', 'Somatória de quantidade de moedas', 'V', { dec: 5, opcional: true }),
      c(60, 65, 'avisoDebito', 'Número do aviso de débito', 'N', { opcional: true }),
      c(66, 230, 'cnab2', 'Uso exclusivo FEBRABAN/CNAB', 'B'),
      c(231, 240, 'ocorrencias', 'Códigos das ocorrências para retorno', 'A', { ocorrencias: true })
    ])
  };

  L.trailerArquivo = {
    id: 'trailerArquivo', registro: '9', nome: 'Trailer de arquivo', curto: 'Trailer arquivo',
    campos: [].concat(controle('9', '9999'), [
      c(9, 17, 'cnab1', 'Uso exclusivo FEBRABAN/CNAB', 'B'),
      c(18, 23, 'qtdLotes', 'Quantidade de lotes do arquivo', 'N'),
      c(24, 29, 'qtdRegistros', 'Quantidade de registros do arquivo', 'N'),
      c(30, 35, 'qtdContas', 'Quantidade de contas para conciliação', 'N', { opcional: true }),
      c(36, 240, 'cnab2', 'Uso exclusivo FEBRABAN/CNAB', 'B')
    ])
  };

  L.desconhecido = {
    id: 'desconhecido', registro: '?', nome: 'Registro não identificado', curto: 'Desconhecido', generico: true,
    campos: [
      c(1, 3, 'banco', 'Código do banco na compensação', 'N'),
      c(4, 7, 'lote', 'Lote de serviço', 'N'),
      c(8, 8, 'registro', 'Tipo de registro', 'A'),
      c(9, 240, 'conteudo', 'Conteúdo', 'A')
    ]
  };

  // Confere a integridade dos layouts (cada um precisa cobrir 1-240 sem buracos).
  Object.keys(L).forEach(function (k) {
    let pos = 1;
    L[k].campos.forEach(function (f) {
      if (f.s !== pos) throw new Error('Layout ' + k + ': campo ' + f.id + ' começa em ' + f.s + ', esperado ' + pos);
      pos = f.e + 1;
    });
    if (pos !== 241) throw new Error('Layout ' + k + ' termina em ' + (pos - 1));
    L[k].mapa = {};
    L[k].campos.forEach(function (f) { L[k].mapa[f.id] = f; });
  });

  // ---------------------------------------------------------------------------
  // Leitura
  // ---------------------------------------------------------------------------

  function identificarLayout(linha) {
    const reg = linha.charAt(7);
    if (reg === '0') return L.headerArquivo;
    if (reg === '1') return L.headerLote;
    if (reg === '3') {
      const seg = linha.charAt(13);
      if (seg === 'A') return L.segmentoA;
      if (seg === 'B') return linha.slice(14, 17).trim() ? L.segmentoBPix : L.segmentoB;
      return L.detalheGenerico;
    }
    if (reg === '5') return L.trailerLote;
    if (reg === '9') return L.trailerArquivo;
    return L.desconhecido;
  }

  function problema(nivel, msg, campo) {
    const p = { nivel: nivel, msg: msg };
    if (campo) p.campo = campo;
    return p;
  }

  function descreverOcorrencias(raw) {
    const codigos = [];
    for (let i = 0; i < raw.length; i += 2) {
      const cod = raw.slice(i, i + 2);
      if (cod.trim()) codigos.push(cod.trim());
    }
    return codigos;
  }

  function lerCampo(f, linha, ctx) {
    const raw = linha.slice(f.s - 1, f.e);
    const tam = f.e - f.s + 1;
    const r = { campo: f, raw: raw, valor: null, texto: '', problemas: [] };
    const vazio = raw.trim() === '';
    const zeros = /^0+$/.test(raw);

    if (f.fixo !== undefined && raw !== f.fixo) {
      r.problemas.push(problema('erro', 'Esperado "' + f.fixo + '", encontrado "' + raw + '"'));
    }

    switch (f.tipo) {
      case 'B':
        r.valor = raw;
        r.texto = vazio ? '(brancos)' : raw.trim();
        if (!vazio) r.problemas.push(problema('aviso', 'Campo de uso FEBRABAN deveria estar em branco'));
        break;
      case 'N':
      case 'V':
        if (vazio) {
          r.valor = f.tipo === 'V' ? 0 : '';
          r.texto = '(em branco)';
          if (!f.opcional) r.problemas.push(problema('erro', 'Campo numérico em branco (preencha com zeros)'));
        } else if (!/^\d+$/.test(raw)) {
          r.valor = f.tipo === 'V' ? 0 : raw;
          r.texto = raw;
          r.problemas.push(problema('erro', 'Campo numérico com caractere não numérico'));
        } else if (f.tipo === 'V') {
          r.valor = parseInt(raw, 10);
          r.texto = formatarNumero(r.valor, f.dec || 0);
        } else {
          r.valor = raw;
          r.texto = raw.replace(/^0+(?=\d)/, '');
        }
        break;
      case 'D':
        r.valor = raw;
        if (vazio || zeros) {
          r.texto = '(sem data)';
          if (!f.opcional) r.problemas.push(problema('erro', 'Data não informada'));
        } else if (!dataValida(raw)) {
          r.texto = raw;
          r.problemas.push(problema('erro', 'Data inválida (formato ddmmaaaa)'));
        } else {
          r.texto = dataTexto(raw);
        }
        break;
      case 'H':
        r.valor = raw;
        if (!horaValida(raw)) {
          r.texto = raw;
          r.problemas.push(problema('erro', 'Hora inválida (formato hhmmss)'));
        } else {
          r.texto = raw.slice(0, 2) + ':' + raw.slice(2, 4) + ':' + raw.slice(4);
        }
        break;
      default: // A
        r.valor = raw.trim();
        r.texto = vazio ? '(em branco)' : r.valor;
        if (/[^\x20-\x7E]/.test(raw)) r.problemas.push(problema('aviso', 'Contém caractere acentuado ou especial'));
        if (f.obrigatorio && vazio) r.problemas.push(problema('erro', 'Campo obrigatório em branco'));
        if (f.ocorrencias) {
          const codigos = descreverOcorrencias(raw);
          r.codigos = codigos;
          if (ctx.tipoArquivo === 'remessa') {
            if (codigos.length) r.problemas.push(problema('aviso', 'Na remessa, o campo de ocorrências deve ir em branco'));
          } else if (codigos.length) {
            r.texto = codigos.map(function (cd) { return cd + ' — ' + (OCORRENCIAS[cd] || 'código não catalogado'); }).join('; ');
            codigos.forEach(function (cd) {
              if (!OCORRENCIAS[cd]) r.problemas.push(problema('aviso', 'Ocorrência "' + cd + '" não consta na tabela FEBRABAN desta ferramenta (pode ser específica do banco)'));
            });
          }
        }
        break;
    }

    if (f.dominio && r.problemas.length === 0) {
      const chave = f.tipo === 'A' ? raw.trim() : raw;
      const dom = DOM[f.dominio];
      if (chave !== '' && !(f.opcional && /^0+$/.test(chave))) {
        if (dom[chave] !== undefined) r.texto = chave + ' — ' + dom[chave];
        else if (f.dominio === 'formaIniciacao' && dom[pad2(+chave)] !== undefined && /^\d+$/.test(chave)) r.texto = chave + ' — ' + dom[pad2(+chave)];
        else r.problemas.push(problema('aviso', 'Valor "' + chave + '" não reconhecido na tabela FEBRABAN'));
      }
    }
    void tam;
    return r;
  }

  function lerLinha(texto, numero, ctx) {
    const linha = texto.padEnd(240, ' ').slice(0, 240);
    const layout = identificarLayout(linha);
    const res = { numero: numero, bruto: texto, linha: linha, layout: layout, campos: [], valores: {}, problemas: [] };
    layout.campos.forEach(function (f) {
      const r = lerCampo(f, linha, ctx);
      res.campos.push(r);
      res.valores[f.id] = r.valor;
      r.problemas.forEach(function (p) { p.campo = f.id; res.problemas.push(p); });
    });

    // Validações de registro
    res.campos.forEach(function (r) {
      if (!r.campo.documento) return;
      const tipo = res.valores[r.campo.documento];
      const doc = r.raw;
      if (!/^\d{14}$/.test(doc)) return;
      let ok = true, nomeDoc = '';
      if (tipo === '1') { ok = cpfValido(doc.slice(3)) && /^000/.test(doc); nomeDoc = 'CPF'; }
      else if (tipo === '2') { ok = cnpjValido(doc); nomeDoc = 'CNPJ'; }
      else return;
      if (!ok) {
        const p = problema('aviso', nomeDoc + ' com dígito verificador inválido', r.campo.id);
        r.problemas.push(p); res.problemas.push(p);
      }
    });

    if (layout.id === 'segmentoA') {
      const v = res.valores;
      if (v.valorPagamento === 0) res.problemas.push(problema('erro', 'Valor do pagamento zerado', 'valorPagamento'));
      if (v.camara === '000' && ctx.banco && v.bancoFavorecido !== ctx.banco) {
        res.problemas.push(problema('aviso', 'Câmara 000 (crédito em conta) com banco do favorecido diferente do banco do arquivo', 'camara'));
      }
      if ((v.camara === '018' || v.camara === '700' || v.camara === '988') && v.bancoFavorecido === '000') {
        res.problemas.push(problema('erro', 'TED/DOC sem banco do favorecido', 'bancoFavorecido'));
      }
    }
    if (layout.generico) {
      res.problemas.push(problema('aviso', layout.id === 'desconhecido'
        ? 'Tipo de registro "' + linha.charAt(7) + '" não reconhecido'
        : 'Segmento "' + linha.charAt(13) + '" ainda não é detalhado por esta ferramenta'));
    }
    return res;
  }

  function separarLinhas(texto) {
    texto = String(texto).replace(/\x1A/g, '');
    let linhas = texto.split(/\r\n|\n|\r/);
    while (linhas.length && linhas[linhas.length - 1].trim() === '') linhas.pop();
    if (linhas.length === 1 && linhas[0].length > 240 && linhas[0].length % 240 === 0) {
      const unica = linhas[0];
      linhas = [];
      for (let i = 0; i < unica.length; i += 240) linhas.push(unica.slice(i, i + 240));
    }
    return linhas;
  }

  const ORDEM = { 'inicio': ['0'], '0': ['1', '9'], '1': ['3', '5'], '3': ['3', '5'], '5': ['1', '9'], '9': [] };
  const NOME_REG = { 'inicio': 'início do arquivo', '0': 'header de arquivo', '1': 'header de lote', '3': 'detalhe', '5': 'trailer de lote', '9': 'trailer de arquivo', '?': 'registro desconhecido' };

  function statusOcorrencia(codigos) {
    if (!codigos || !codigos.length) return 'pendente';
    if (codigos.some(function (cd) { return OCORRENCIAS_SUCESSO.indexOf(cd) >= 0; })) return 'efetivado';
    if (codigos.every(function (cd) { return OCORRENCIAS_AGENDADO.indexOf(cd) >= 0; })) return 'agendado';
    return 'rejeitado';
  }

  /**
   * Lê e valida um arquivo CNAB 240 completo.
   * @param {string} texto conteúdo do arquivo
   * @returns {{linhas, lotes, pagamentos, problemas, resumo}}
   */
  function lerArquivo(texto) {
    const brutas = separarLinhas(texto);
    const res = { linhas: [], lotes: [], pagamentos: [], problemas: [], resumo: {} };
    const ctx = { tipoArquivo: null, banco: null };

    const h = brutas[0] || '';
    if (h.charAt(7) === '0') {
      ctx.banco = h.slice(0, 3);
      const cod = h.charAt(142);
      ctx.tipoArquivo = cod === '2' ? 'retorno' : cod === '1' ? 'remessa' : null;
    }

    function add(linhaObj, nivel, msg, campo) {
      const p = problema(nivel, msg, campo);
      p.estrutural = true;
      if (linhaObj) { linhaObj.problemas.push(p); }
      res.problemas.push(Object.assign({ linha: linhaObj ? linhaObj.numero : null }, p));
    }

    if (!brutas.length) {
      add(null, 'erro', 'Arquivo vazio');
      res.resumo = { tipoArquivo: null, qtdLinhas: 0, erros: 1, avisos: 0 };
      return res;
    }

    brutas.forEach(function (b, i) {
      const l = lerLinha(b, i + 1, ctx);
      if (b.length !== 240) {
        l.problemas.unshift(problema('erro', 'Linha com ' + b.length + ' posições (esperado 240)'));
      }
      res.linhas.push(l);
    });

    // Estrutura
    let anterior = 'inicio', lote = null, esperadoLote = 1, ultimoA = null, anteriorLinha = null;
    res.linhas.forEach(function (l) {
      const reg = l.layout.registro;
      const v = l.valores;
      if (ctx.banco && v.banco !== ctx.banco) add(l, 'erro', 'Código do banco diferente do header (' + ctx.banco + ')', 'banco');
      if (ORDEM[anterior] && ORDEM[anterior].indexOf(reg) < 0) {
        add(l, 'erro', 'Registro "' + NOME_REG[reg] + '" fora de ordem (veio depois de ' + NOME_REG[anterior] + ')', 'registro');
      }

      if (reg === '1') {
        if (lote) add(l, 'erro', 'Lote ' + lote.numero + ' não foi fechado com trailer de lote');
        lote = { numero: v.lote, header: l, detalhes: [], trailer: null, soma: 0, qtdRegistros: 1, formaLancamento: v.formaLancamento, tipoServico: v.tipoServico, pagamentos: [] };
        if (parseInt(v.lote, 10) !== esperadoLote) add(l, 'erro', 'Lote ' + v.lote + ' fora de sequência (esperado ' + String(esperadoLote).padStart(4, '0') + ')', 'lote');
        esperadoLote = parseInt(v.lote, 10) + 1 || esperadoLote + 1;
        res.lotes.push(lote);
        ultimoA = null;
      } else if (reg === '3') {
        if (!lote) { add(l, 'erro', 'Registro de detalhe fora de um lote'); }
        else {
          lote.qtdRegistros++;
          lote.detalhes.push(l);
          if (v.lote !== lote.numero) add(l, 'erro', 'Nº do lote (' + v.lote + ') diferente do header de lote (' + lote.numero + ')', 'lote');
          const esperado = lote.detalhes.length;
          if (parseInt(v.sequencial, 10) !== esperado) add(l, 'erro', 'Sequencial ' + v.sequencial + ' fora de ordem (esperado ' + String(esperado).padStart(5, '0') + ')', 'sequencial');
          if (l.layout.id === 'segmentoA') {
            lote.soma += v.valorPagamento || 0;
            ultimoA = l;
            const oc = l.campos[l.campos.length - 1].codigos || [];
            const pag = {
              linha: l.numero, lote: lote.numero, formaLancamento: lote.formaLancamento,
              nome: v.nomeFavorecido, banco: v.bancoFavorecido, agencia: v.agenciaFavorecido,
              dvAgencia: v.dvAgenciaFavorecido, conta: v.contaFavorecido, dvConta: v.dvContaFavorecido,
              camara: v.camara, valor: v.valorPagamento, data: v.dataPagamento, seuNumero: v.seuNumero,
              nossoNumero: v.nossoNumero, valorReal: v.valorReal, dataReal: v.dataReal,
              ocorrencias: oc, status: ctx.tipoArquivo === 'retorno' ? statusOcorrencia(oc) : null,
              inscricao: '', chavePix: ''
            };
            res.pagamentos.push(pag);
            lote.pagamentos.push(pag);
          } else if (l.layout.segmento === 'B') {
            if (!anteriorLinha || anteriorLinha.layout.id !== 'segmentoA') add(l, 'aviso', 'Segmento B sem segmento A imediatamente antes', 'segmento');
            if (ultimoA) {
              const pag = res.pagamentos[res.pagamentos.length - 1];
              pag.inscricao = v.inscricao;
              pag.chavePix = v.chavePix || '';
              const pix = ultimoA.valores.camara === '009';
              if (pix && l.layout.id !== 'segmentoBPix') add(l, 'aviso', 'Pagamento PIX (câmara 009) com segmento B no formato tradicional, sem forma de iniciação');
              if (l.layout.id === 'segmentoBPix') {
                const fi = pad2(+v.formaIniciacao || 0);
                if (fi !== '05' && !v.chavePix) add(l, 'erro', 'Forma de iniciação por chave, mas a chave PIX está em branco', 'chavePix');
                if (fi === '05' && ultimoA.valores.contaFavorecido === '000000000000') add(l, 'erro', 'PIX por dados bancários sem conta do favorecido no segmento A');
              }
            }
          }
        }
      } else if (reg === '5') {
        if (!lote) { add(l, 'erro', 'Trailer de lote sem header de lote'); }
        else {
          lote.qtdRegistros++;
          lote.trailer = l;
          if (v.lote !== lote.numero) add(l, 'erro', 'Nº do lote (' + v.lote + ') diferente do header de lote (' + lote.numero + ')', 'lote');
          if (parseInt(v.qtdRegistros, 10) !== lote.qtdRegistros) add(l, 'erro', 'Quantidade de registros informada: ' + parseInt(v.qtdRegistros, 10) + ' — contada: ' + lote.qtdRegistros, 'qtdRegistros');
          const temA = lote.detalhes.some(function (d) { return d.layout.id === 'segmentoA'; });
          if (temA && v.somaValores !== lote.soma) add(l, 'erro', 'Somatória informada: ' + formatarMoeda(v.somaValores) + ' — soma dos segmentos A: ' + formatarMoeda(lote.soma), 'somaValores');
          lote = null;
        }
      } else if (reg === '9') {
        if (lote) add(l, 'erro', 'Lote ' + lote.numero + ' não foi fechado com trailer de lote');
        if (parseInt(v.qtdLotes, 10) !== res.lotes.length) add(l, 'erro', 'Quantidade de lotes informada: ' + parseInt(v.qtdLotes, 10) + ' — contada: ' + res.lotes.length, 'qtdLotes');
        if (parseInt(v.qtdRegistros, 10) !== res.linhas.length) add(l, 'erro', 'Quantidade de registros informada: ' + parseInt(v.qtdRegistros, 10) + ' — contada: ' + res.linhas.length, 'qtdRegistros');
      }
      anterior = reg === '?' ? anterior : reg;
      anteriorLinha = l;
    });
    if (anterior !== '9') add(null, 'erro', 'Arquivo termina sem trailer de arquivo (registro 9)');

    // Junta problemas de campo na lista geral
    res.linhas.forEach(function (l) {
      l.problemas.forEach(function (p) {
        if (!p.estrutural) res.problemas.push(Object.assign({ linha: l.numero }, p));
      });
    });
    res.problemas.sort(function (a, b) { return (a.linha || 1e9) - (b.linha || 1e9); });

    const ha = res.linhas[0].layout.id === 'headerArquivo' ? res.linhas[0].valores : {};
    const total = res.pagamentos.reduce(function (s, p) { return s + (p.valor || 0); }, 0);
    const resumo = {
      tipoArquivo: ctx.tipoArquivo,
      banco: ha.banco || null,
      nomeBanco: ha.nomeBanco || BANCOS[ha.banco] || '',
      empresa: ha.nomeEmpresa || '',
      inscricao: ha.inscricao || '',
      dataGeracao: ha.dataGeracao && dataValida(ha.dataGeracao) ? dataTexto(ha.dataGeracao) : '',
      horaGeracao: ha.horaGeracao || '',
      nsa: ha.nsa ? String(parseInt(ha.nsa, 10)) : '',
      versaoLayout: ha.versaoLayout || '',
      qtdLinhas: res.linhas.length,
      qtdLotes: res.lotes.length,
      qtdPagamentos: res.pagamentos.length,
      valorTotal: total,
      erros: res.problemas.filter(function (p) { return p.nivel === 'erro'; }).length,
      avisos: res.problemas.filter(function (p) { return p.nivel === 'aviso'; }).length
    };
    if (ctx.tipoArquivo === 'retorno') {
      const por = {};
      res.pagamentos.forEach(function (p) {
        por[p.status] = por[p.status] || { qtd: 0, valor: 0 };
        por[p.status].qtd++; por[p.status].valor += p.valor || 0;
      });
      resumo.porStatus = por;
    }
    res.resumo = resumo;
    return res;
  }

  // ---------------------------------------------------------------------------
  // Geração
  // ---------------------------------------------------------------------------

  function formatarCampo(f, v) {
    const n = f.e - f.s + 1;
    if (v === undefined || v === null || v === '') v = f.fixo !== undefined ? f.fixo : undefined;
    switch (f.tipo) {
      case 'B': return ' '.repeat(n);
      case 'N':
      case 'V': {
        if (v === undefined) return '0'.repeat(n);
        const d = typeof v === 'number' ? String(Math.round(v)) : soDigitos(v);
        if (d.length > n) throw new Error('Campo "' + f.nome + '" (' + f.s + '-' + f.e + ') aceita ' + n + ' dígitos; recebeu "' + v + '"');
        return d.padStart(n, '0');
      }
      case 'D': return v === undefined ? '0'.repeat(n) : formatarData(v);
      case 'H': return v === undefined ? '0'.repeat(n) : formatarHora(v);
      default: {
        let s = semAcento(v === undefined ? '' : v);
        if (!f.preservarCaixa) s = s.toUpperCase();
        return s.slice(0, n).padEnd(n, ' ');
      }
    }
  }

  function montarLinha(layout, valores) {
    let out = '';
    layout.campos.forEach(function (f) { out += formatarCampo(f, valores[f.id]); });
    if (out.length !== 240) throw new Error('Layout ' + layout.id + ' gerou ' + out.length + ' posições');
    return out;
  }

  function definirCampo(linha, layout, id, valor) {
    const f = layout.mapa[id];
    if (!f) throw new Error('Campo ' + id + ' não existe em ' + layout.id);
    return linha.slice(0, f.s - 1) + formatarCampo(f, valor) + linha.slice(f.e);
  }

  const TIPO_CHAVE = {
    telefone: '01', celular: '01', fone: '01',
    email: '02', 'e-mail': '02',
    cpf: '03', cnpj: '03', cpfcnpj: '03', documento: '03',
    aleatoria: '04', 'aleatória': '04', evp: '04'
  };

  function inferirTipoChave(chave) {
    const s = String(chave || '').trim();
    if (!s) return '';
    if (s.indexOf('@') > 0) return '02';
    if (/^\+\d{10,15}$/.test(s)) return '01';
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return '04';
    const d = soDigitos(s);
    if ((d.length === 11 && cpfValido(d)) || (d.length === 14 && cnpjValido(d))) return '03';
    if (/^\d{10,11}$/.test(d)) return '01';
    return '';
  }

  function normalizarChave(chave, tipo) {
    const s = String(chave || '').trim();
    if (tipo === '03') return soDigitos(s);
    if (tipo === '01') { const d = soDigitos(s); return '+' + (d.length <= 11 ? '55' + d : d); }
    if (tipo === '02' || tipo === '04') return s.toLowerCase();
    return s;
  }

  const FORMAS = {
    CC: 'Crédito em conta (mesmo banco)',
    TED: 'TED',
    PIX_CHAVE: 'PIX por chave',
    PIX_DADOS: 'PIX por dados bancários'
  };

  function classificarPagamento(p, emp) {
    const forma = String(p.forma || '').toUpperCase().replace(/\s+/g, '_');
    if (forma === 'CC') return { forma: 'CC', formaLancamento: '01', camara: '000', pix: false };
    if (forma === 'TED') {
      const mesma = soDigitos(p.inscricao) !== '' && soDigitos(p.inscricao) === soDigitos(emp.inscricao);
      return { forma: 'TED', formaLancamento: mesma ? '43' : '41', camara: '018', pix: false };
    }
    if (forma === 'PIX' || forma === 'PIX_CHAVE') {
      const tipo = TIPO_CHAVE[String(p.tipoChave || '').toLowerCase()] || inferirTipoChave(p.chave);
      return { forma: 'PIX_CHAVE', formaLancamento: '45', camara: '009', pix: true, iniciacao: tipo };
    }
    if (forma === 'PIX_DADOS') return { forma: 'PIX_DADOS', formaLancamento: '45', camara: '009', pix: true, iniciacao: '05' };
    return null;
  }

  function validarPagamento(p, info, emp) {
    const erros = [];
    if (!info) { erros.push('forma de pagamento inválida (use CC, TED, PIX_CHAVE ou PIX_DADOS)'); return erros; }
    if (!String(p.nome || '').trim()) erros.push('nome do favorecido em branco');
    try { if (parseValor(p.valor) <= 0) erros.push('valor deve ser maior que zero'); } catch (e) { erros.push(e.message.toLowerCase()); }
    try { if (!dataValida(formatarData(p.data))) erros.push('data de pagamento inválida'); } catch (e) { erros.push('data de pagamento inválida ou em branco'); }
    const doc = soDigitos(p.inscricao);
    if (!doc) erros.push('CPF/CNPJ do favorecido em branco');
    else if (doc.length === 11 ? !cpfValido(doc) : doc.length === 14 ? !cnpjValido(doc) : true) erros.push('CPF/CNPJ do favorecido inválido');
    if (info.forma !== 'PIX_CHAVE') {
      if (!soDigitos(p.banco)) erros.push('banco do favorecido em branco');
      if (!soDigitos(p.agencia)) erros.push('agência do favorecido em branco');
      if (!soDigitos(p.conta)) erros.push('conta do favorecido em branco');
    }
    if (info.forma === 'CC' && soDigitos(p.banco).padStart(3, '0') !== soDigitos(emp.banco).padStart(3, '0')) {
      erros.push('crédito em conta exige favorecido no mesmo banco (' + emp.banco + '); use TED ou PIX');
    }
    if (info.forma === 'PIX_CHAVE') {
      if (!String(p.chave || '').trim()) erros.push('chave PIX em branco');
      else if (!info.iniciacao) erros.push('não foi possível identificar o tipo da chave PIX (telefone use +55...)');
    }
    return erros;
  }

  /**
   * Gera um arquivo de remessa CNAB 240 de pagamento a fornecedores.
   *
   * @param {object} cfg
   * @param {object} cfg.empresa  { banco, nomeBanco?, inscricao, tipoInscricao?, nome, convenio?,
   *                                agencia, dvAgencia?, conta, dvConta?, dvAgConta?,
   *                                logradouro?, numero?, complemento?, cidade?, cep?, uf? }
   * @param {object} [cfg.arquivo] { nsa=1, data=agora, versaoArquivo='103', versaoLote='046',
   *                                tipoServico='20', mensagem?, aviso='0' }
   * @param {Array}  cfg.pagamentos [{ forma: 'CC'|'TED'|'PIX_CHAVE'|'PIX_DADOS', nome, inscricao,
   *                                banco?, agencia?, dvAgencia?, conta?, dvConta?, valor (reais),
   *                                data, seuNumero?, finalidadeTed?, chave?, tipoChave?, ispb?,
   *                                txid?, informacao? }]
   * @returns {{texto: string, linhas: string[], lotes: Array}}
   */
  function gerarRemessa(cfg) {
    const emp = cfg.empresa || {};
    const arq = cfg.arquivo || {};
    const pagamentos = cfg.pagamentos || [];
    const agora = arq.data ? new Date(arq.data) : new Date();

    const errosEmp = [];
    const banco = soDigitos(emp.banco).padStart(3, '0');
    if (!soDigitos(emp.banco)) errosEmp.push('código do banco');
    if (!soDigitos(emp.inscricao)) errosEmp.push('CPF/CNPJ da empresa');
    if (!String(emp.nome || '').trim()) errosEmp.push('nome da empresa');
    if (!soDigitos(emp.agencia)) errosEmp.push('agência da empresa');
    if (!soDigitos(emp.conta)) errosEmp.push('conta da empresa');
    if (!pagamentos.length) errosEmp.push('ao menos um pagamento');
    if (errosEmp.length) {
      const e = new Error('Preencha: ' + errosEmp.join(', '));
      e.detalhes = errosEmp.map(function (m) { return { item: null, msg: 'Falta ' + m }; });
      throw e;
    }

    const detalhes = [];
    const grupos = [];
    const porForma = {};
    pagamentos.forEach(function (p, i) {
      const info = classificarPagamento(p, emp);
      validarPagamento(p, info, emp).forEach(function (m) { detalhes.push({ item: i + 1, msg: m }); });
      if (!info) return;
      if (!porForma[info.formaLancamento]) { porForma[info.formaLancamento] = []; grupos.push(info.formaLancamento); }
      porForma[info.formaLancamento].push({ p: p, info: info });
    });
    if (detalhes.length) {
      const e = new Error('Há ' + detalhes.length + ' problema(s) nos pagamentos');
      e.detalhes = detalhes;
      throw e;
    }

    const empCampos = {
      banco: banco,
      tipoInscricao: emp.tipoInscricao || tipoInscricaoPorDocumento(emp.inscricao),
      inscricao: emp.inscricao, convenio: emp.convenio,
      agencia: emp.agencia, dvAgencia: emp.dvAgencia, conta: emp.conta, dvConta: emp.dvConta,
      dvAgConta: emp.dvAgConta, nomeEmpresa: emp.nome
    };
    const linhas = [];
    linhas.push(montarLinha(L.headerArquivo, Object.assign({}, empCampos, {
      nomeBanco: emp.nomeBanco || BANCOS[banco] || '',
      codigoRemessaRetorno: '1', dataGeracao: agora, horaGeracao: agora,
      nsa: arq.nsa || 1, versaoLayout: arq.versaoArquivo || '103', densidade: arq.densidade || '0'
    })));

    const lotes = [];
    grupos.forEach(function (forma, iLote) {
      const nLote = iLote + 1;
      linhas.push(montarLinha(L.headerLote, Object.assign({}, empCampos, {
        lote: nLote, operacao: 'C', tipoServico: arq.tipoServico || '20', formaLancamento: forma,
        versaoLote: arq.versaoLote || '046', mensagem: arq.mensagem,
        logradouro: emp.logradouro, numero: emp.numero, complemento: emp.complemento,
        cidade: emp.cidade, cep: soDigitos(emp.cep).slice(0, 5), complementoCep: soDigitos(emp.cep).slice(5, 8),
        uf: emp.uf, formaPagServico: '01'
      })));
      let seq = 0, soma = 0;
      porForma[forma].forEach(function (item) {
        const p = item.p, info = item.info;
        const valor = parseValor(p.valor);
        const semConta = info.forma === 'PIX_CHAVE';
        seq++;
        linhas.push(montarLinha(L.segmentoA, {
          banco: banco, lote: nLote, sequencial: seq, tipoMovimento: '0', codigoInstrucao: '00',
          camara: info.camara,
          bancoFavorecido: semConta ? '000' : p.banco,
          agenciaFavorecido: semConta ? '' : p.agencia,
          dvAgenciaFavorecido: semConta ? '' : p.dvAgencia,
          contaFavorecido: semConta ? '' : p.conta,
          dvContaFavorecido: semConta ? '' : p.dvConta,
          nomeFavorecido: p.nome, seuNumero: p.seuNumero,
          dataPagamento: p.data, tipoMoeda: 'BRL', quantidadeMoeda: 0, valorPagamento: valor,
          finalidadeTed: info.forma === 'TED' ? (p.finalidadeTed || '') : '',
          finalidadeDoc: info.forma === 'TED' ? (p.finalidadeDoc || '') : '',
          aviso: arq.aviso || '0'
        }));
        seq++;
        const doc = soDigitos(p.inscricao);
        if (info.pix) {
          linhas.push(montarLinha(L.segmentoBPix, {
            banco: banco, lote: nLote, sequencial: seq,
            formaIniciacao: info.iniciacao,
            tipoInscricao: tipoInscricaoPorDocumento(doc), inscricao: doc,
            txid: p.txid, informacao: p.informacao,
            chavePix: info.forma === 'PIX_CHAVE' ? normalizarChave(p.chave, info.iniciacao) : '',
            ispb: p.ispb
          }));
        } else {
          linhas.push(montarLinha(L.segmentoB, {
            banco: banco, lote: nLote, sequencial: seq,
            tipoInscricao: tipoInscricaoPorDocumento(doc), inscricao: doc,
            logradouro: p.logradouro, numero: p.numero, complemento: p.complemento, bairro: p.bairro,
            cidade: p.cidade, cep: soDigitos(p.cep).slice(0, 5), complementoCep: soDigitos(p.cep).slice(5, 8), uf: p.uf,
            dataVencimento: p.data, valorDocumento: valor, ispb: p.ispb
          }));
        }
        soma += valor;
      });
      linhas.push(montarLinha(L.trailerLote, { banco: banco, lote: nLote, qtdRegistros: seq + 2, somaValores: soma, somaMoedas: 0 }));
      lotes.push({ numero: nLote, formaLancamento: forma, descricao: DOM.formaLancamento[forma], quantidade: porForma[forma].length, valor: soma });
    });

    linhas.push(montarLinha(L.trailerArquivo, { banco: banco, qtdLotes: grupos.length, qtdRegistros: linhas.length + 1, qtdContas: 0 }));
    return { texto: linhas.join('\r\n') + '\r\n', linhas: linhas, lotes: lotes };
  }

  // ---------------------------------------------------------------------------
  // Simulação de retorno
  // ---------------------------------------------------------------------------

  const REJEICOES_CONTA = ['AN', 'AM', 'AT', 'AL', 'AO'];
  const REJEICOES_PIX = ['PJ', 'PM', 'AT', 'PA'];

  /**
   * Gera um arquivo de retorno simulado a partir de uma remessa.
   * @param {string} texto remessa
   * @param {object} [op]
   * @param {'sucesso'|'rejeitar'|'aleatorio'|'agendado'} [op.modo='sucesso']
   * @param {string} [op.codigo]       ocorrência usada no modo 'rejeitar' (padrão AN)
   * @param {number} [op.percentual]   % de rejeição no modo 'aleatorio' (padrão 30)
   * @param {object} [op.porLinha]     { nºLinhaDoSegmentoA: 'codigo' } — tem prioridade sobre o modo
   * @param {number|string} [op.semente]
   * @param {Date} [op.data]
   * @returns {{texto: string, linhas: string[], resultado: Array}}
   */
  function simularRetorno(texto, op) {
    op = op || {};
    const arq = lerArquivo(texto);
    if (arq.resumo.tipoArquivo !== 'remessa') throw new Error('O arquivo informado não é uma remessa (posição 143 do header deve ser 1)');
    const rnd = prng(op.semente != null ? op.semente : Date.now());
    const agora = op.data ? new Date(op.data) : new Date();
    const pct = op.percentual != null ? op.percentual : 30;
    const resultado = [];
    let nn = 0;

    function decidir(l) {
      if (op.porLinha && op.porLinha[l.numero]) return op.porLinha[l.numero];
      const pix = l.valores.camara === '009';
      switch (op.modo) {
        case 'rejeitar': return op.codigo || (pix ? 'PJ' : 'AN');
        case 'agendado': return 'BD';
        case 'aleatorio': {
          if (rnd() * 100 >= pct) return '00';
          const lista = pix ? REJEICOES_PIX : REJEICOES_CONTA;
          return lista[Math.floor(rnd() * lista.length)];
        }
        default: return '00';
      }
    }

    const linhas = arq.linhas.map(function (l) {
      let s = l.linha;
      const lay = l.layout;
      switch (lay.id) {
        case 'headerArquivo':
          s = definirCampo(s, lay, 'codigoRemessaRetorno', '2');
          s = definirCampo(s, lay, 'dataGeracao', agora);
          s = definirCampo(s, lay, 'horaGeracao', agora);
          break;
        case 'headerLote':
        case 'trailerLote':
          s = definirCampo(s, lay, 'ocorrencias', '00');
          break;
        case 'segmentoA': {
          const cod = decidir(l);
          nn++;
          s = definirCampo(s, lay, 'nossoNumero', 'SIM' + String(nn).padStart(12, '0'));
          if (OCORRENCIAS_SUCESSO.indexOf(cod.slice(0, 2)) >= 0) {
            s = definirCampo(s, lay, 'dataReal', l.valores.dataPagamento);
            s = definirCampo(s, lay, 'valorReal', l.valores.valorPagamento);
          } else {
            s = definirCampo(s, lay, 'dataReal', '');
            s = definirCampo(s, lay, 'valorReal', 0);
          }
          s = definirCampo(s, lay, 'ocorrencias', cod);
          resultado.push({ linha: l.numero, nome: l.valores.nomeFavorecido, valor: l.valores.valorPagamento, codigo: cod, descricao: OCORRENCIAS[cod.slice(0, 2)] || '' });
          break;
        }
      }
      return s;
    });
    return { texto: linhas.join('\r\n') + '\r\n', linhas: linhas, resultado: resultado };
  }

  // ---------------------------------------------------------------------------
  // Dados de exemplo
  // ---------------------------------------------------------------------------

  function gerarCpf(rnd) {
    const n = []; for (let i = 0; i < 9; i++) n.push(Math.floor(rnd() * 10));
    for (let t = 9; t < 11; t++) {
      let s = 0; for (let i = 0; i < t; i++) s += n[i] * (t + 1 - i);
      n.push(((10 * s) % 11) % 10);
    }
    return n.join('');
  }

  function gerarCnpj(rnd) {
    const n = []; for (let i = 0; i < 8; i++) n.push(Math.floor(rnd() * 10));
    n.push(0, 0, 0, 1);
    const calc = function (len) {
      let s = 0, p = len - 7;
      for (let i = 0; i < len; i++) { s += n[i] * p--; if (p < 2) p = 9; }
      const r = s % 11; return r < 2 ? 0 : 11 - r;
    };
    n.push(calc(12)); n.push(calc(13));
    return n.join('');
  }

  /** Monta uma configuração completa de exemplo (dados fictícios). */
  function exemplo(semente, dataPagamento) {
    const rnd = prng(semente != null ? semente : 240);
    const data = dataPagamento || new Date();
    const empresa = {
      banco: '341', nomeBanco: 'ITAU UNIBANCO', inscricao: gerarCnpj(rnd), nome: 'EMPRESA EXEMPLO LTDA',
      convenio: '000123456', agencia: '1234', dvAgencia: '', conta: '56789', dvConta: '0',
      logradouro: 'AV PAULISTA', numero: '1000', complemento: 'CONJ 101', cidade: 'SAO PAULO', cep: '01310100', uf: 'SP'
    };
    const forn = [
      ['Papelaria Central Ltda', 'TED', '237'], ['Transportes Rápidos SA', 'TED', '001'],
      ['Maria Aparecida Souza', 'PIX_CHAVE', ''], ['Limpeza Total ME', 'CC', '341'],
      ['João Pereira Serviços', 'PIX_CHAVE', ''], ['Gráfica Horizonte Ltda', 'PIX_DADOS', '104'],
      ['Tech Soluções em TI Ltda', 'TED', '033'], ['Ana Beatriz Lima', 'PIX_CHAVE', '']
    ];
    const pagamentos = forn.map(function (f, i) {
      const pj = /Ltda|SA|ME/.test(f[0]);
      const doc = pj ? gerarCnpj(rnd) : gerarCpf(rnd);
      const p = {
        forma: f[1], nome: f[0], inscricao: doc, banco: f[2],
        agencia: String(1000 + Math.floor(rnd() * 8999)), dvAgencia: '',
        conta: String(10000 + Math.floor(rnd() * 899999)), dvConta: String(Math.floor(rnd() * 10)),
        valor: (Math.round((150 + rnd() * 9850) * 100) / 100).toFixed(2),
        data: data, seuNumero: 'NF' + String(1001 + i)
      };
      if (f[1] === 'TED') p.finalidadeTed = '00005';
      if (f[1] === 'PIX_CHAVE') {
        const tipos = ['cpf', 'email', 'telefone', 'aleatoria'];
        const t = tipos[i % 4];
        p.tipoChave = t;
        p.chave = t === 'cpf' ? doc : t === 'email' ? f[0].split(' ')[0].toLowerCase() + '@exemplo.com.br'
          : t === 'telefone' ? '+55119' + String(10000000 + Math.floor(rnd() * 89999999))
          : '123e4567-e89b-42d3-a456-' + String(Math.floor(rnd() * 1e12)).padStart(12, '0');
        p.banco = ''; p.agencia = ''; p.conta = ''; p.dvConta = '';
      }
      return p;
    });
    return { empresa: empresa, arquivo: { nsa: 1, tipoServico: '20' }, pagamentos: pagamentos };
  }

  return {
    versao: '1.0.0',
    layouts: L,
    dominios: DOM,
    ocorrencias: OCORRENCIAS,
    bancos: BANCOS,
    formas: FORMAS,
    lerArquivo: lerArquivo,
    lerLinha: function (texto, ctx) { return lerLinha(texto, 1, ctx || {}); },
    gerarRemessa: gerarRemessa,
    simularRetorno: simularRetorno,
    montarLinha: montarLinha,
    definirCampo: definirCampo,
    exemplo: exemplo,
    util: {
      semAcento: semAcento, soDigitos: soDigitos, formatarData: formatarData, formatarMoeda: formatarMoeda,
      formatarNumero: formatarNumero, parseValor: parseValor, cpfValido: cpfValido, cnpjValido: cnpjValido,
      dataValida: dataValida, dataTexto: dataTexto, inferirTipoChave: inferirTipoChave, statusOcorrencia: statusOcorrencia
    }
  };
});
