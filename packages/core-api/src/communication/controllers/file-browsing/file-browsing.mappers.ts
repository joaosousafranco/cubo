import { type Failure, isFailure } from '@jsfsi-core/ts-crossplatform';
import {
  BadRequestException,
  ForbiddenException,
  type HttpException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';

import { FileNotFoundFailure } from '../../../domain/models/FileNotFoundFailure';
import { FileNotReadableFailure } from '../../../domain/models/FileNotReadableFailure';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { InvalidPathFailure } from '../../../domain/models/InvalidPathFailure';
import { TaskNotFoundFailure } from '../../../domain/models/TaskNotFoundFailure';
import { WorkspaceNotFoundFailure } from '../../../domain/models/WorkspaceNotFoundFailure';
import { failureView } from '../commands/commands.mappers';

/**
 * Files the viewer shows in place: pictures, plain text, PDFs, sound, video and web pages. Anything else, whatever its
 * type, is sent as a download.
 */
export const INLINE_RAW =
  /\.(png|jpe?g|gif|webp|avif|bmp|ico|txt|md|markdown|json|csv|log|pdf|mp4|m4v|webm|mov|ogv|mp3|wav|ogg|oga|m4a|aac|flac|opus|html?)$/i;

/** PDFs: a browser draws none inside a sandbox, and a PDF runs nothing at the office's origin. */
export const UNSANDBOXED_RAW = /\.pdf$/i;

/** Web pages: the files the office hands a fallback for what their sandbox takes away. */
export const WEB_PAGE = /\.html?$/i;

/**
 * A raw file opened as a page runs in an opaque origin: its scripts run, but it cannot read the office's storage, and its
 * requests to the office carry no origin the office accepts.
 */
export const RAW_SANDBOX =
  'sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads';

/**
 * What a web page shown from a raw file may load: nothing from other websites. It cannot send a form or set its own base
 * address, and only the office's own pages may frame it. It is still a page: a link or a redirect in it can take the person
 * to another site. Its inline scripts and styles run, data and blob
 * pictures, fonts and media show, and what sits beside it in the office (its own relative scripts, styles and pictures)
 * loads from the same address. A page that needs a CDN script, a web font or a remote picture shows without them.
 */
export const WEB_PAGE_POLICY = `${RAW_SANDBOX}; default-src 'none'; img-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src 'self' data: blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'`;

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
  const anchor =
    /<head\b[^>]*>/i.exec(text) ?? /<html\b[^>]*>/i.exec(text) ?? /<!doctype\b[^>]*>/i.exec(text);
  const at = anchor ? anchor.index + anchor[0].length : 0;
  return Buffer.concat([page.subarray(0, at), Buffer.from(STORAGE_FALLBACK), page.subarray(at)]);
}

/** Why a file could not be shown, as the HTTP answer the console reads: the failure's view, with its status. */
export function filesException(failure: Failure): HttpException {
  const view = failureView(failure);
  if (isFailure(InvalidPathFailure)(failure)) return new BadRequestException(view);
  if (isFailure(FileNotReadableFailure)(failure)) return new ForbiddenException(view);
  if (isFailure(FileNotFoundFailure)(failure)) return new NotFoundException(view);
  if (isFailure(WorkspaceNotFoundFailure)(failure)) return new NotFoundException(view);
  if (isFailure(FloorNotFoundFailure)(failure)) return new NotFoundException(view);
  if (isFailure(TaskNotFoundFailure)(failure)) return new NotFoundException(view);
  return new InternalServerErrorException(view);
}

/** The bytes a request asked for, both ends included; `unsatisfiable` when the file has none of them. */
export type ByteRange = { readonly start: number; readonly end: number } | 'unsatisfiable';

/**
 * The one range a `Range` header asks of a file of `size` bytes. A header that is not a single `bytes` range is not
 * understood, and the whole file is sent, as the standard allows.
 */
export function byteRange(header: string | undefined, size: number): ByteRange | undefined {
  const asked = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!asked || (asked[1] === '' && asked[2] === '')) return undefined;
  const [, first = '', last = ''] = asked;
  if (first === '') {
    const length = Number(last);
    return length === 0 || size === 0
      ? 'unsatisfiable'
      : { start: Math.max(size - length, 0), end: size - 1 };
  }
  const start = Number(first);
  if (last !== '' && Number(last) < start) return undefined;
  if (start >= size) return 'unsatisfiable';
  return { start, end: last === '' ? size - 1 : Math.min(Number(last), size - 1) };
}

/** The most of a web page held in memory to be shown as a page; a bigger one is sent as a download. */
export const MAX_PAGE_BYTES = 10 * 1024 * 1024;

/** A file's weak validator, from its size and the moment it last changed. */
export function rawEtag(file: { readonly size: number; readonly modifiedAt: Date }): string {
  return `W/"${file.size.toString(16)}-${file.modifiedAt.getTime().toString(16)}"`;
}
