const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const express = require('express');
const serveStatic = require('serve-static');
const passport = require('passport');
const Strategy = require('passport-local').Strategy;
const users = require('./lib/users.js');
const builder = require('./lib/builder.js');
const utils = require('./lib/utils.js');
const mailer = require('./lib/mailer.js');
const csrf = require('./lib/csrf.js');
const routes = require('./lib/routes.js');

var behindProxy = utils.env('BEHIND_PROXY') == '1';
var tlsCert = utils.env('TLS_CERT');
var tlsKey = utils.env('TLS_KEY');
var httpsEnabled = Boolean(tlsCert && tlsKey);
var serveHttps = behindProxy || httpsEnabled;
var host = utils.env('HOST') || '127.0.0.1';
var port = utils.env('PORT') || 3939;

if ((tlsCert && !tlsKey) || (!tlsCert && tlsKey)) {
  console.error('Set both MULBERRYPRESS_TLS_CERT and MULBERRYPRESS_TLS_KEY to serve HTTPS directly');
  process.exit(1);
}

if (serveHttps && !utils.env('SESSION_SECRET')) {
  console.error('MULBERRYPRESS_SESSION_SECRET must be set when serving HTTPS');
  process.exit(1);
}

// Build the static site first
builder.build();
var config = builder.getConfig();

// Configure the local strategy for Passport
passport.use(new Strategy(function(username, password, cb) {
    users.findByUsername(username, function(err, user) {
      if (err) { return cb(err); }
      if (!user) { return cb(null, false); }
      if (!users.validate(user, password)) { return cb(null, false); }
      return cb(null, user);
    });
}));

passport.serializeUser(function(user, cb) {
  cb(null, user.id);
});

passport.deserializeUser(function(id, cb) {
  users.findById(id, function (err, user) {
    if (err) { return cb(err); }
    cb(null, user);
  });
});

// Express app setup
var app = express();

if (behindProxy || httpsEnabled) {
  app.set('trust proxy', 1);
}

app.set('views', `themes/${config.adminTheme}/views`);
app.set('view engine', 'ejs');

if (behindProxy) {
  app.use((req, res, next) => {
    var proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    if (proto && proto != 'https') {
      return res.redirect(301, 'https://' + req.headers.host + req.originalUrl);
    }
    next();
  });
}

app.use((req, res, next) => {
  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noimageindex');
  next();
});

app.use(require('body-parser').urlencoded({ extended: true, limit: '1mb' }));
app.use(require('express-session')({
  secret: utils.env('SESSION_SECRET') || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  proxy: serveHttps,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: serveHttps
  }
}));
app.use(passport.initialize());
app.use(passport.session());
app.use(csrf.ensureToken);

app.use('/', routes);

app.use(serveStatic(builder.dirs.out, {
  setHeaders: (res, reqpath) => {
    if (utils.isTextFile(reqpath)) {
      res.setHeader('Content-Type', 'text/plain');
      res.setHeader('Content-Disposition', `inline; filename="${path.parse(reqpath).base}"`);
    }
  }
}));

function onListen(listener) {
  var address = listener.address();
  var scheme = httpsEnabled ? 'https' : 'http';
  console.log(`Server started on ${scheme}://${address.address}:${address.port}`);
  if (!serveHttps) {
    console.log('Local HTTP only. For a public site, terminate TLS or set MULBERRYPRESS_TLS_CERT and MULBERRYPRESS_TLS_KEY.');
  }
  if (!utils.env('SESSION_SECRET')) {
    console.log('MULBERRYPRESS_SESSION_SECRET is not set; sessions will reset when the server restarts.');
  }
  if (users.empty()) {
    console.log('No admin user yet. Create one locally before exposing the site:');
    console.log('  MULBERRYPRESS_ADMIN_PASSWORD=... mulberrypress create-user <username>');
    console.log('Signup stays open until the first user is created.');
  }
}

var listener;
if (httpsEnabled) {
  listener = https.createServer({
    cert: fs.readFileSync(tlsCert),
    key: fs.readFileSync(tlsKey)
  }, app).listen(port, host, () => onListen(listener));
}
else {
  listener = http.createServer(app).listen(port, host, () => onListen(listener));
}