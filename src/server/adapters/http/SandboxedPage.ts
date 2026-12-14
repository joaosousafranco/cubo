/** Web pages: the files the office hands a fallback for what their sandbox takes away. */
export const WEB_PAGE = /\.html?$/i;

/**
 * Runs first in a sandboxed page. Its opaque origin has no storage and no cookies: touching `localStorage`,
 * `sessionStorage` or `document.cookie` throws, and a page that reads its saved settings or best score on load would stop
 * there. This hands it stores that keep their values while the page is open.
 */
export const STORAGE_FALLBACK = `<script>(function(){function store(){var d=new Map();return{get length(){return d.size},key:function(i){var k=Array.from(d.keys())[i];return k===undefined?null:k},getItem:function(k){k=String(k);return d.has(k)?d.get(k):null},setItem:function(k,v){d.set(String(k),String(v))},removeItem:function(k){d.delete(String(k))},clear:function(){d.clear()}}}['localStorage','sessionStorage'].forEach(function(n){try{window[n]}catch(e){try{Object.defineProperty(window,n,{value:store(),configurable:true})}catch(_){}}});try{document.cookie}catch(e){try{var c='';Object.defineProperty(document,'cookie',{get:function(){return c},set:function(v){c=String(v).split(';')[0]},configurable:true})}catch(_){}}})();</script>`;

/**
 * The page with the fallback in front of its own scripts: after its `<head>` opens, else after `<html>` or the doctype
 * (before it, the page would lose standards mode), else at its start. The page's bytes stay as they are, whatever their
 * encoding.
 */
export function withStorageFallback(page: Buffer): Buffer {
  const text = page.toString('latin1');
  const anchor = /<head\b[^>]*>/i.exec(text) ?? /<html\b[^>]*>/i.exec(text) ?? /<!doctype\b[^>]*>/i.exec(text);
  const at = anchor ? anchor.index + anchor[0].length : 0;
  return Buffer.concat([page.subarray(0, at), Buffer.from(STORAGE_FALLBACK), page.subarray(at)]);
}
