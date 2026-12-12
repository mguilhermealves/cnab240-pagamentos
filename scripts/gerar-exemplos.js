// Gera os arquivos da pasta exemplos/ (dados fictícios). Uso: npm run exemplos
const fs = require('fs');
const path = require('path');
const C = require('../js/cnab240.js');

const dir = path.join(__dirname, '..', 'exemplos');
const cfg = C.exemplo(240, new Date(2027, 0, 15));
cfg.arquivo.data = new Date(2027, 0, 14, 9, 0, 0);
const rem = C.gerarRemessa(cfg);
fs.writeFileSync(path.join(dir, 'remessa_pagamento_fornecedores.rem'), rem.texto, 'latin1');

const ret = C.simularRetorno(rem.texto, { modo: 'aleatorio', percentual: 35, semente: 7, data: new Date(2027, 0, 15, 7, 0, 0) });
fs.writeFileSync(path.join(dir, 'retorno_pagamento_fornecedores.ret'), ret.texto, 'latin1');

// Uma remessa com erros de propósito, para testar o validador
const linhas = rem.linhas.slice();
const i = linhas.findIndex((l) => l[13] === 'A');
linhas[i] = linhas[i].slice(0, 119) + '000000000099999' + linhas[i].slice(134); // valor alterado: trailer não bate
linhas[i + 1] = linhas[i + 1].slice(0, 230);                                    // linha curta
linhas[2] = linhas[2].slice(0, 93) + '31022027' + linhas[2].slice(101);         // data impossível
fs.writeFileSync(path.join(dir, 'remessa_com_erros.rem'), linhas.join('\r\n') + '\r\n', 'latin1');

console.log('Exemplos gerados em', dir);
