// node translate-script.mjs <demo-script.json> : the demo agent's script (what the made-up agents say and do) in
// Portuguese, so the pt videos show an office that speaks it. Every English text is replaced everywhere it appears, the
// text the office matches a delegated task on included, so the script stays consistent. Code, commands and file paths stay.
import { readFileSync, writeFileSync } from 'node:fs';

const PT = {
  'Let customers apply a discount code at checkout': 'Permitir que os clientes apliquem um código de desconto no checkout',
  'Show how much more to spend for free shipping on the cart page': 'Mostrar quanto falta gastar para ter portes grátis na página do carrinho',
  'Discount codes at checkout': 'Códigos de desconto no checkout',
  'Free-shipping banner': 'Aviso de portes grátis',
  'Discount code field': 'Campo do código de desconto',
  'Review discount codes': 'Rever códigos de desconto',
  'Read the cart and checkout code': 'Ler o código do carrinho e do checkout',
  'Write the acceptance criteria': 'Escrever os critérios de aceitação',
  'Hand the work out': 'Repartir o trabalho',
  'Check the reports': 'Verificar os relatórios',
  'Write acceptance criteria': 'Escrever critérios de aceitação',
  'Read the cart': 'Ler o carrinho',
  'Write shippingBanner': 'Escrever shippingBanner',
  'Install a browser to check the page': 'Instalar um navegador para verificar a página',
  'Write applyDiscount': 'Escrever applyDiscount',
  'Add its tests': 'Acrescentar os testes',
  'Install vitest and run them': 'Instalar o vitest e correr os testes',
  'Read the diff on office/discount-code-field': 'Ler as alterações em office/discount-code-field',
  'Read the diff': 'Ler as alterações',
  'Check the edge cases': 'Verificar os casos-limite',
  'Check expiry and a zero total': 'Verificar a validade e um total a zero',
  Report: 'Relatar',
  'Add a discount-code field to checkout': 'Acrescentar um campo de código de desconto ao checkout',
  'Customers can type a code; apply it to the order total and show the saving. Keep the change in src/checkout.':
    'Os clientes podem escrever um código; aplica-o ao total da encomenda e mostra a poupança. Mantém a alteração em src/checkout.',
  'Review the discount-code change': 'Rever a alteração do código de desconto',
  "Read the engineer's branch for correctness and edge cases (expired codes, totals below zero) and report back.":
    'Lê o ramo do engenheiro quanto à correção e aos casos-limite (códigos expirados, totais abaixo de zero) e devolve um relatório.',
  'The cart now says how much more to spend for free shipping. It is committed on its branch.':
    'O carrinho passa a dizer quanto falta gastar para ter portes grátis. Está guardado no seu ramo.',
  'Installed playwright and checked the banner in the cart page.': 'Instalei o playwright e verifiquei o aviso na página do carrinho.',
  'I did not check the page in a browser, as you asked.': 'Não verifiquei a página num navegador, como pediu.',
  'Acceptance criteria: a code takes a percentage off the order total, an expired or unknown code changes nothing, the total never goes below zero.\n\nI gave the build to Grace and the review to Edsger.':
    'Critérios de aceitação: um código tira uma percentagem ao total da encomenda, um código expirado ou desconhecido não altera nada e o total nunca fica abaixo de zero.\n\nEntreguei a construção à Grace e a revisão ao Edsger.',
  'I added applyDiscount with two codes, expiry and a floor at zero, and committed it with its tests.':
    'Acrescentei applyDiscount com dois códigos, validade e um mínimo de zero, e guardei-o com os seus testes.',
  'Installed vitest. Tests pass: 2 passed.': 'Instalei o vitest. Os testes passam: 2 passaram.',
  'I left the tests unrun, as you asked.': 'Deixei os testes por correr, como pediu.',
  'Looks correct. Expiry and the zero floor are covered by the tests. One suggestion: move the code list out of the module once there are more than a handful.':
    'Parece correto. A validade e o mínimo de zero estão cobertos pelos testes. Uma sugestão: tirar a lista de códigos do módulo quando houver mais do que meia dúzia.',
  'Discount codes are ready for you to review.\n\n- A code takes a percentage off the order total; an unknown or expired code changes nothing, and the total never goes below zero.\n- Grace built it with two tests, and they pass.\n- Edsger reviewed it: correct, with one small suggestion for later.':
    'Os códigos de desconto estão prontos para rever.\n\n- Um código tira uma percentagem ao total da encomenda; um código desconhecido ou expirado não altera nada e o total nunca fica abaixo de zero.\n- A Grace construiu-o com dois testes, e passam.\n- O Edsger reviu-o: está correto, com uma pequena sugestão para depois.',
};

const file = process.argv[2];
let text = readFileSync(file, 'utf8');
for (const [english, portuguese] of Object.entries(PT).sort((a, b) => b[0].length - a[0].length)) {
  text = text.split(JSON.stringify(english).slice(1, -1)).join(JSON.stringify(portuguese).slice(1, -1));
}
writeFileSync(file, text);
JSON.parse(text);
console.log(`${file}: Portuguese`);
