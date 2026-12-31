/**
 * The public address, in miniature: one origin for the site and its API, with the same paths as in production.
 * /projects/prodataviz/{api/…,docs,redoc,openapi.json} go to the API without the prefix, the rest to the site.
 */
import http from 'node:http';

const PREFIX = '/projects/prodataviz';
const site = new URL(process.env.FRONTEND || 'http://127.0.0.1:3000');
const api = new URL(process.env.BACKEND || 'http://127.0.0.1:8000');

http.createServer((req, res) => {
    const toApi = new RegExp(`^${PREFIX}/(api/|docs\\b|redoc\\b|openapi\\.json)`).test(req.url);
    const target = toApi ? api : site;
    const upstream = http.request({
        host: target.hostname,
        port: target.port,
        method: req.method,
        path: toApi ? req.url.slice(PREFIX.length) : req.url,
        headers: { ...req.headers, 'x-forwarded-host': req.headers.host, 'x-forwarded-proto': 'http' },
    }, answer => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
    });
    upstream.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502).end());
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
}).listen(Number(process.env.PORT || 4000), '127.0.0.1');
