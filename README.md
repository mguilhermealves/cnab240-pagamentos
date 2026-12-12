# CNAB 240 · Pagamentos

Ferramenta web para **ler, validar e gerar arquivos CNAB 240 (FEBRABAN) de pagamento a fornecedores**, e para **simular o retorno do banco**. Serve para testar posições antes de mandar o arquivo para homologação.

Roda 100% no navegador: o arquivo **não é enviado para nenhum servidor**. Dá para usar pelo GitHub Pages, abrindo o `index.html` direto do disco, ou com o arquivo único `dist/cnab240.html`.

## O que ela faz

| Função | Detalhes |
|---|---|
| **Ler remessa e retorno** | Mostra cada linha campo a campo, com posição inicial e final, tamanho, tipo, conteúdo bruto (espaços visíveis) e interpretação. Uma régua colorida mostra onde cada campo cai nas 240 posições. |
| **Validar posições** | Tamanho da linha, campos numéricos com letras, datas e horas impossíveis, constantes, ordem dos registros, sequencial no lote, nº do lote, código do banco, totais do trailer de lote (qtd. e soma), totais do trailer de arquivo, CPF/CNPJ, códigos fora da tabela FEBRABAN. |
| **Gerar remessa de teste** | Formulário ou importação de CSV/planilha. Agrupa os pagamentos em lotes por forma de lançamento e calcula os trailers sozinho. |
| **Simular retorno** | A partir de uma remessa: todos efetivados, todos agendados, todos rejeitados com um código ou rejeição aleatória, com ajuste por pagamento. Preenche ocorrências, nosso número, data e valor real. |

### Cobertura da versão 1

- Header e trailer de arquivo (registros 0 e 9)
- Header e trailer de lote de pagamento (registros 1 e 5)
- **Segmento A**: crédito em conta (01), TED de outra titularidade (41), TED de mesma titularidade (43), PIX transferência (45)
- **Segmento B**: formato tradicional (endereço/CPF/CNPJ) e formato PIX (forma de iniciação, TXID, chave)
- Outros segmentos (J, J-52, O, N…) são reconhecidos e listados, mas ainda sem detalhamento campo a campo

## Como usar

**Online:** ative o GitHub Pages do repositório (veja abaixo) e acesse `https://SEU-USUARIO.github.io/cnab240-pagamentos/`.

**Local:** baixe o repositório e abra o `index.html` no navegador. Não precisa de servidor nem de instalação.

**Arquivo único:** `npm run build` gera `dist/cnab240.html`, com tudo embutido, para mandar por e-mail ou deixar na rede da empresa.

### Gerar remessa a partir de planilha

Baixe o modelo pela própria tela (**Baixar modelo CSV**). Colunas aceitas (separador `;` ou tab, primeira linha com cabeçalho):

```
forma;nome;cpf_cnpj;banco;agencia;dv_agencia;conta;dv_conta;chave_pix;valor;data;seu_numero;finalidade_ted
TED;Papelaria Central Ltda;11222333000181;237;1234;;567890;1;;1.500,00;15/01/2027;NF1001;00005
PIX_CHAVE;Maria Souza;52998224725;;;;;;maria@exemplo.com.br;250,00;15/01/2027;NF1003;
```

`forma`: `CC` (crédito em conta no mesmo banco), `TED`, `PIX_CHAVE` ou `PIX_DADOS`. O tipo da chave PIX é identificado automaticamente (telefone no formato `+55…`).

### Usar como biblioteca

O núcleo (`js/cnab240.js`) não tem dependências e funciona no Node.js e no navegador.

```js
const CNAB240 = require('./js/cnab240.js');

// Ler e validar
const arq = CNAB240.lerArquivo(fs.readFileSync('retorno.ret', 'latin1'));
console.log(arq.resumo);        // banco, empresa, totais, erros, avisos, efetivados/rejeitados
console.log(arq.problemas);     // [{ nivel: 'erro'|'aviso', linha, campo, msg }]
console.log(arq.pagamentos);    // cada segmento A com favorecido, valor, ocorrências e status

// Gerar remessa
const { texto } = CNAB240.gerarRemessa({
  empresa: { banco: '341', inscricao: '11222333000181', nome: 'MINHA EMPRESA LTDA',
             convenio: '123456', agencia: '1234', conta: '56789', dvConta: '0' },
  arquivo: { nsa: 1 },
  pagamentos: [
    { forma: 'TED', nome: 'Fornecedor A', inscricao: '11444777000161', banco: '237',
      agencia: '1234', conta: '567890', dvConta: '1', valor: '1500,00', data: '15/01/2027' },
    { forma: 'PIX_CHAVE', nome: 'Fornecedor B', inscricao: '52998224725',
      chave: 'contato@fornecedorb.com.br', valor: 250, data: '2027-01-15' }
  ]
});

// Simular retorno
const ret = CNAB240.simularRetorno(texto, { modo: 'aleatorio', percentual: 30, semente: 1 });
```

## Estrutura do projeto

```
index.html                 interface
css/style.css              estilos (tema claro/escuro)
js/cnab240.js              núcleo: layouts, leitura, validação, geração, retorno
js/app.js                  lógica da interface
exemplos/                  remessa, retorno e uma remessa com erros (dados fictícios)
tests/                     testes do núcleo (node --test)
scripts/                   geração dos exemplos e do HTML único
```

## Ajustar para o layout do seu banco

O padrão seguido é o FEBRABAN 240 (arquivo versão **103**, lote **046**). Cada banco tem seu manual e alguns pontos costumam mudar:

- formato do segmento B para PIX (posições e forma de iniciação);
- códigos de finalidade de TED/DOC;
- códigos de ocorrência próprios no retorno;
- uso de campos "reservados" e do convênio.

Os layouts são declarados como listas de campos em `js/cnab240.js` (procure por `L.segmentoA`, `L.segmentoBPix` etc.):

```js
c(120, 134, 'valorPagamento', 'Valor do pagamento', 'V', { dec: 2 }),
```

Para mudar uma posição, ajuste o campo ali. Ao carregar, o código confere se cada layout cobre exatamente 1–240 sem buracos nem sobreposição.

## Publicar no GitHub Pages

1. Suba o repositório para o GitHub.
2. Em **Settings → Pages**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`.
3. Em um ou dois minutos o site estará no endereço mostrado na página.

## Desenvolvimento

```bash
npm test            # roda os testes (Node 18+)
npm run exemplos    # regenera a pasta exemplos/
npm run build       # gera dist/cnab240.html
```

Não há dependências para instalar.

## Contribuindo

Contribuições são bem-vindas, principalmente:

- segmentos J/J-52 (boletos), O (tributos com código de barras) e N (tributos sem código de barras);
- perfis por banco (Itaú SISPAG, Bradesco Multipag, BB, Santander, Caixa, Sicoob…);
- novos códigos de ocorrência com fonte (manual do banco/FEBRABAN).

Abra uma issue com o trecho do manual (sem dados reais de clientes) ou um PR com testes.

## Aviso

Ferramenta de apoio para testes. Os arquivos gerados devem ser homologados com o banco antes de qualquer uso em produção. **Nunca publique arquivos reais em issues**: eles contêm dados bancários e documentos de terceiros.

## Licença

[MIT](LICENSE)
# cnab240-pagamentos
