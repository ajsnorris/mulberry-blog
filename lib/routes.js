const fs = require('fs');
const path = require('path');
const express = require('express');
const passport = require('passport');
const ensureLogin = require('connect-ensure-login').ensureLoggedIn;
const multer = require('multer');
const sharp = require('sharp');
const users = require('./users.js');
const builder = require('./builder.js');
const utils = require('./utils.js');
const mailer = require('./mailer.js');
const csrf = require('./csrf.js');

const router = express.Router();
var config = builder.getConfig();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: utils.MAX_UPLOAD_BYTES,
    files: 1,
    fields: 10
  },
  fileFilter: (req, file, cb) => {
    var ext = path.extname(file.originalname || '').toLowerCase();
    if (!utils.IMAGE_EXTENSIONS.includes(ext)) {
      return cb(new Error('Only JPG, PNG, GIF, and WebP images are allowed'));
    }
    cb(null, true);
  }
});

function requireSafeSlug(req, res, next) {
  if (!utils.isSafeSlug(req.params.slug)) {
    return res.status(400).send('Invalid slug');
  }
  next();
}

function pagePath(slug) {
  return utils.safeJoin(`${builder.dirs.src}/pages`, `${slug}.md`);
}

function commentPath(slug) {
  var dir = utils.safeJoin(builder.dirs.data, slug);
  if (!dir) {
    return null;
  }
  return path.join(dir, 'comments.json');
}

function mediaPath(dir, filename) {
  return utils.safeJoin(dir, filename);
}

function receiveUpload(req, res, next) {
  upload.single('image')(req, res, (err) => {
    if (err) {
      var message = err.code == 'LIMIT_FILE_SIZE'
        ? 'Image must be 8 MB or smaller'
        : (err.message || 'Upload failed');
      return res.status(400).send(message);
    }
    next();
  });
}

router.get('/admin', ensureLogin(), (req, res) => {
  res.redirect('/content');
})

router.get('/content', ensureLogin(), (req, res) => {
  res.render('content', { user: req.user, pages: builder.getPages(), config: builder.getConfig() });
});

router.get('/login', (req, res) => {
  if (users.empty())
    res.redirect('signup');
  else
    res.render('login', {config: builder.getConfig()});
});

router.get('/signup', (req, res) => {
  if (users.empty())
    res.render('signup', {config: builder.getConfig()});
  else
    res.redirect('/');
});

router.post('/signup', csrf.verify, (req, res) => {
  if (!users.empty()) {
    return res.redirect('/login');
  }

  var username = (req.body.username || '').trim();
  var password = req.body.password || '';
  var passconfirm = req.body.passconfirm || '';

  if (password == passconfirm) {
    if (username.length == 0) {
      res.send("Username cannot be blank");
    }
    else if (password.length == 0) {
      res.send("Password cannot be blank");
    }
    else {
      users.create(username, password);
      res.redirect('/login');
    }
  }
  else {
    res.send("Passwords don't match. Hit back and try again");
  }
});

router.post('/login',
  csrf.verify,
  passport.authenticate('local', { successReturnToOrRedirect: '/', failureRedirect: '/login' }),
  (req, res) => { res.redirect('/content'); }
);

router.post('/logout', csrf.verify, (req, res) => {
  req.logout(() => {
    res.redirect('/');
  });
});

router.get('/settings', ensureLogin(), (req, res) => {
  res.render('settings', Object.assign({user: req.user}, {config: builder.getConfig()}));
});

router.post('/settings', ensureLogin(), csrf.verify, (req, res) => {
  var status = builder.setConfig(req.body);
  builder.build();
  config = builder.getConfig();
  req.app.set('views', `themes/${config.adminTheme}/views`);
  var viewData = Object.assign({user: req.user}, {config: builder.getConfig()});
  viewData['message'] = status;
  res.render('settings', viewData);
});

router.post('/posts', ensureLogin(), csrf.verify, (req, res) => {
  var slug = utils.slugify(req.body.title || '');
  var filename = utils.isSafeSlug(slug) ? pagePath(slug) : null;
  if (!filename) {
    return res.status(400).send('Title must produce a valid page slug');
  }
  
  var draft = '';
  if (req.body.draft) {
    draft = 'draft: true\n';
  }

  var metadata = `---\ntitle: ${req.body.title}\n${draft}---\n# ${req.body.title}`;
  fs.writeFileSync(filename, metadata);

  builder.buildPage(`${slug}.md`);
  builder.buildIndex();
  
  res.redirect("/" + slug + "/edit");
});

router.get('/:slug/edit', ensureLogin(), requireSafeSlug, (req, res) => {
  var filename = pagePath(req.params.slug);
  if (fs.existsSync(filename)) {
    res.render('editor', {
      config: builder.getConfig(),
      content: fs.readFileSync(filename, 'utf8'),
      saveurl: `/${req.params.slug}/save`
    });
  }
  else {
    res.redirect("/" + req.params.slug);
  }
});

router.post('/:slug/delete', ensureLogin(), csrf.verify, requireSafeSlug, (req, res) => {
  var filename = pagePath(req.params.slug);
  if (filename && fs.existsSync(filename)) {
    fs.unlinkSync(filename);
  }

  var datadir = utils.safeJoin(builder.dirs.data, req.params.slug);
  if (datadir && fs.existsSync(datadir)) {
    fs.rmSync(datadir, {recursive: true});
  }

  builder.build();
  res.redirect("/content");
});

router.post('/:slug/save', ensureLogin(), csrf.verify, requireSafeSlug, (req, res) => {
  var filename = pagePath(req.params.slug);
  if (!filename) {
    return res.status(400).send('Invalid slug');
  }
  fs.writeFileSync(filename, req.body.content);
  var page = builder.buildPage(`${req.params.slug}.md`);
  builder.buildIndex();
  if (page.draft) {
    res.redirect("/" + req.params.slug + "/edit");
  }
  else {
    res.redirect("/" + req.params.slug);
  }
})

router.post('/:slug/comments', requireSafeSlug, (req, res) => {
  var filename = commentPath(req.params.slug);
  var comments = [];
  if (fs.existsSync(filename)) {
    comments = JSON.parse(fs.readFileSync(filename, 'utf8'));
  }
  else {
    fs.mkdirSync(path.dirname(filename));
    fs.writeFileSync(filename, "[]");
  }

  if (req.body.name && req.body.text &&
      comments.length < builder.getConfig().maxComments &&
      req.body.text.length >= 2 && req.body.name.length <= 256 &&
      req.body.text.length <= builder.getConfig().maxCommentLength) {
    const pages = builder.getPages();
    const page = pages.find(el => el.name.indexOf(req.params.slug) == 0)

    if (page && page.comments == false) {
      return res.redirect("/" + req.params.slug);
    }
    
    const comment = {name: req.body.name, text: req.body.text, id: Date.now(), slug: req.params.slug};
    comments.push(comment);
    fs.writeFileSync(filename, JSON.stringify(comments));

    config = builder.getConfig();
    if (config.emailNotifications) {
      mailer.mail(comment, page, config);
    }

    builder.buildPage(`${req.params.slug}.md`);
  }

  res.redirect("/" + req.params.slug + "#comments");
})

router.get('/media', ensureLogin(), (req, res) => {
  var images = [];
  fs.readdirSync(`${builder.dirs.src}/media/`).forEach(file=> {
    images.push({name: file, url: `/media/${file}`})
  })

  res.render('media', { user: req.user, images, config: builder.getConfig() });
})

router.post('/cleanup', ensureLogin(), csrf.verify, (req, res) => {
  Object.keys(req.body).forEach(file => {
    if (file == '_csrf')
      return;

    if (!utils.isSafeMediaName(file))
      return;

    var mediaFile = mediaPath(`${builder.dirs.src}/media`, file);
    var publicFile = mediaPath(`${builder.dirs.out}/media`, file);
    if (mediaFile && fs.existsSync(mediaFile)) {
      fs.unlinkSync(mediaFile)
    }
    if (publicFile && fs.existsSync(publicFile)) {
      fs.unlinkSync(publicFile)
    }
  })

  res.redirect('/media');
})

router.get('/comments', ensureLogin(), (req, res) => {
  var comments = [];

  fs.readdirSync(`${builder.dirs.data}`).forEach(entry => {
    if (fs.lstatSync(`${builder.dirs.data}/` + entry).isDirectory()) {
      const commentsFilePath = `${builder.dirs.data}/` + entry + '/comments.json';
      if (fs.existsSync(commentsFilePath)) {
        JSON.parse(fs.readFileSync(commentsFilePath, 'utf8')).forEach(c => comments.push(c))
        comments.sort((a, b) => (b.id - a.id))
      }
    }
  })

  res.render('comments', { user: req.user, comments, config: builder.getConfig() })
})

router.post('/moderate/:slug/:cid', ensureLogin(), csrf.verify, requireSafeSlug, (req, res) => {
  if (!utils.isSafeCommentId(req.params.cid)) {
    return res.redirect('/comments');
  }

  var filename = commentPath(req.params.slug);

  var comments = [];
  if (filename && fs.existsSync(filename)) {
    comments = JSON.parse(fs.readFileSync(filename, 'utf8'));
  }
  else {
    return res.redirect('/comments');
  }

  fs.writeFileSync(filename, JSON.stringify(comments.filter(c => c.id != req.params.cid)));

  builder.buildPage(`${req.params.slug}.md`);
  
  res.redirect('/comments');
});

router.post('/approve/:slug/:cid', ensureLogin(), csrf.verify, requireSafeSlug, (req, res) => {
  if (!utils.isSafeCommentId(req.params.cid)) {
    return res.redirect('/comments');
  }

  var filename = commentPath(req.params.slug);

  var comments = [];
  if (filename && fs.existsSync(filename)) {
    comments = JSON.parse(fs.readFileSync(filename, 'utf8'));
  }
  else {
    return res.redirect('/comments');
  }

  for (const c of comments) {
    if (c.id == req.params.cid)
      c.approved = true;
  }

  fs.writeFileSync(filename, JSON.stringify(comments));

  builder.buildPage(`${req.params.slug}.md`);

  res.redirect('/comments');
});

router.post('/upload', ensureLogin(), receiveUpload, csrf.verify, async function (req, res) {
  if (!req.file || !req.file.buffer) {
    return res.status(400).send('Choose an image to upload');
  }

  var originalExt = path.extname(req.file.originalname || '').toLowerCase();
  var filename = utils.safeMediaName(req.body.rename || req.file.originalname, originalExt);
  var imagePath = filename ? mediaPath(`${builder.dirs.src}/media`, filename) : null;
  var publicPath = filename ? mediaPath(`${builder.dirs.out}/media`, filename) : null;

  if (!filename || !imagePath || !publicPath) {
    return res.status(400).send('Invalid image filename');
  }

  try {
    var image = sharp(req.file.buffer).rotate();
    var metadata = await image.metadata();
    if (!metadata.format || !['jpeg', 'png', 'gif', 'webp'].includes(metadata.format)) {
      return res.status(400).send('Only JPG, PNG, GIF, and WebP images are allowed');
    }

    if (req.body.resize) {
      var w = req.body.width ? parseInt(req.body.width, 10) : null;
      var h = req.body.height ? parseInt(req.body.height, 10) : null;
      if (w && (w < 1 || w > 4000)) w = 4000;
      if (h && (h < 1 || h > 4000)) h = 4000;
      image = image.resize(w, h, {
        fit: sharp.fit.inside,
        withoutEnlargement: true
      });
    }

    fs.mkdirSync(`${builder.dirs.src}/media`, { recursive: true });
    fs.mkdirSync(`${builder.dirs.out}/media`, { recursive: true });
    await image.toFile(imagePath);
    fs.copyFileSync(imagePath, publicPath);
  }
  catch (err) {
    return res.status(400).send('Could not process image');
  }

  if ((req.headers.accept || '').includes('application/json')) {
    return res.json({ name: filename, url: `/media/${filename}` });
  }

  res.redirect('/media');
});

module.exports = router;