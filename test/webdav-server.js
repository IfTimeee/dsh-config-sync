// Minimal WebDAV endpoint used only to verify the config-sync plugin locally.
// Supports MKCOL, PROPFIND (Depth 1), PUT, GET and DELETE over an in-memory map.
const http = require('node:http')

const files = new Map()
const dirs = new Set(['/'])

function ensureParents(path) {
  const parts = path.split('/').filter(Boolean)
  let acc = ''
  for (let i = 0; i < parts.length - 1; i += 1) {
    acc += '/' + parts[i]
    dirs.add(acc)
  }
}

function multistatus(path) {
  const base = path === '/' ? '' : path
  const prefix = base + '/'
  const rows = []
  rows.push(`<d:response><d:href>${encodeURI(base || '/')}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`)
  for (const dir of dirs) {
    if (dir === '/' || !dir.startsWith(prefix)) continue
    if (dir.slice(prefix.length).includes('/')) continue
    rows.push(`<d:response><d:href>${encodeURI(dir + '/')}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`)
  }
  for (const [file, body] of files) {
    if (!file.startsWith(prefix)) continue
    if (file.slice(prefix.length).includes('/')) continue
    rows.push(`<d:response><d:href>${encodeURI(file)}</d:href><d:propstat><d:prop><d:getcontentlength>${body.length}</d:getcontentlength></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`)
  }
  return `<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">${rows.join('')}</d:multistatus>`
}

const server = http.createServer((request, response) => {
  const chunks = []
  request.on('data', (chunk) => chunks.push(chunk))
  request.on('end', () => {
    const body = Buffer.concat(chunks)
    const url = new URL(request.url, 'http://127.0.0.1')
    const path = (decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/')
    if (request.method === 'MKCOL') {
      dirs.add(path)
      response.writeHead(201)
      response.end()
      return
    }
    if (request.method === 'PROPFIND') {
      response.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8' })
      response.end(multistatus(path))
      return
    }
    if (request.method === 'PUT') {
      if (!dirs.has(path.slice(0, path.lastIndexOf('/')) || '/')) ensureParents(path)
      files.set(path, body.toString('utf8'))
      response.writeHead(201)
      response.end()
      return
    }
    if (request.method === 'GET') {
      if (!files.has(path)) {
        response.writeHead(404)
        response.end()
        return
      }
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      response.end(files.get(path))
      return
    }
    if (request.method === 'DELETE') {
      files.delete(path)
      response.writeHead(204)
      response.end()
      return
    }
    response.writeHead(405)
    response.end()
  })
})

server.listen(8765, '127.0.0.1', () => {
  console.log('dav test server listening on http://127.0.0.1:8765')
})
