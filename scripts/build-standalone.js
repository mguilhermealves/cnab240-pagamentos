// Gera dist/cnab240.html: a ferramenta inteira em um único arquivo HTML,
// para quem quer baixar e abrir sem servidor. Uso: npm run build
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');
let html = ler('index.html');
html = html.replace('<link rel="stylesheet" href="css/style.css">', () => '<style>\n' + ler('css/style.css') + '</style>');
html = html.replace('<script src="js/cnab240.js"></script>', () => '<script>\n' + ler('js/cnab240.js') + '</script>');
html = html.replace('<script src="js/app.js"></script>', () => '<script>\n' + ler('js/app.js') + '</script>');
fs.mkdirSync(path.join(raiz, 'dist'), { recursive: true });
fs.writeFileSync(path.join(raiz, 'dist', 'cnab240.html'), html);
console.log('dist/cnab240.html gerado (' + Math.round(html.length / 1024) + ' KB)');
