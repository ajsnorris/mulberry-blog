const crypto = require('crypto');

function ensureToken(req, res, next) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }

  res.locals.csrfToken = req.session.csrfToken;
  next();
}

function tokensMatch(sent, expected) {
  if (!sent || !expected) {
    return false;
  }

  var sentBuf = Buffer.from(String(sent));
  var expectedBuf = Buffer.from(String(expected));
  if (sentBuf.length != expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(sentBuf, expectedBuf);
}

function verify(req, res, next) {
  var sent = (req.body && req.body._csrf) || req.headers['x-csrf-token'];
  if (!tokensMatch(sent, req.session && req.session.csrfToken)) {
    return res.status(403).send('Invalid CSRF token');
  }

  next();
}

module.exports = { ensureToken, verify };
