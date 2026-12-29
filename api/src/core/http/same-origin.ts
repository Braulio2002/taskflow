import type { onRequestAsyncHookHandler } from 'fastify';
import type { SecurityLog } from '../../shared/application/security-log.ts';
import { HttpProblemError } from './problem.ts';

/**
 * Las rutas que se autorizan con una cookie solo atienden a la propia web (CSRF). El navegador dice de dónde viene la
 * petición en `Sec-Fetch-Site`, que una página no puede falsificar; los más antiguos solo envían `Origin`.
 */
export function requireSameOrigin(publicOrigin: string, securityLog: SecurityLog): onRequestAsyncHookHandler {
  return async (request) => {
    const site = request.headers['sec-fetch-site'];
    const isSameOrigin = site === undefined ? request.headers.origin === publicOrigin : site === 'same-origin';
    if (isSameOrigin) return;
    securityLog.record({ event: 'request.cross-site-rejected' });
    throw new HttpProblemError('CROSS_SITE_REQUEST');
  };
}
