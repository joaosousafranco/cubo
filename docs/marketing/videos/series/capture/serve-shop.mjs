// Serves the current folder on a port (the Harbor Shop page the QA tests in series clip 12): node serve-shop.mjs 4733
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(readFileSync('index.html')); }).listen(Number(process.argv[2]), '127.0.0.1');
