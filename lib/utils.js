const fs = require('fs');
const path = require('path');

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

function env(name) {
  var current = process.env['MULBERRYPRESS_' + name];
  if (current !== undefined) {
    return current;
  }
  return process.env['SMOLPRESS_' + name];
}

function randomString(len) {
  var possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  var random = Array.from({ length: len }, () => {
    return possible[Math.floor(Math.random() * possible.length)];
  }).join('');

  return random;
}

function slugify(str) {
  str = str.replace(/^\s+|\s+$/g, '');
  str = str.toLowerCase();
  var from = "áäâàãåăčçćďéěëèêẽĕȇíìîïňñóöòôõøðřŕšșťțúůüùûýÿžþÞĐđßÆa·/_,:;";
  var to = "aaaaaaacccdeeeeeeeeiiiinnooooooorrssttuuuuuyyzbBDdBAa------";
  for (let i = 0; i < from.length; i++) {
    str = str.replace(new RegExp(from.charAt(i), 'g'), to.charAt(i));
  }

  str = str.replace(/[^a-z0-9 -]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return str;
}

function isSafeSlug(slug) {
  return typeof slug == 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

function isSafeThemeName(name) {
  return typeof name == 'string' && /^[a-zA-Z0-9_-]+$/.test(name);
}

function isSafeCommentId(cid) {
  return typeof cid == 'string' && /^[0-9]+$/.test(cid);
}

function safeJoin(base, filename) {
  if (!filename || filename != path.basename(filename)) {
    return null;
  }

  var resolvedBase = path.resolve(base);
  var resolved = path.resolve(resolvedBase, filename);
  if (resolved != resolvedBase && !resolved.startsWith(resolvedBase + path.sep)) {
    return null;
  }

  return resolved;
}

function safeMediaName(name, fallbackExt) {
  var base = path.basename(String(name || ''));
  var ext = path.extname(base).toLowerCase();
  var stem = path.basename(base, path.extname(base))
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  if (!ext && fallbackExt) {
    ext = fallbackExt.toLowerCase();
  }

  if (!IMAGE_EXTENSIONS.includes(ext)) {
    return null;
  }

  if (!stem) {
    stem = 'image';
  }

  return stem + ext;
}

function isSafeMediaName(name) {
  return typeof name == 'string' && name == path.basename(name) && name != '.' && name != '..';
}

function clearFolder(path, keepList) {
  if (fs.existsSync(path)) {
    fs.readdirSync(path).forEach(file => {
      if (keepList && keepList.includes(file))
        return;

      var curPath = path + "/" + file;
      if (fs.lstatSync(curPath).isDirectory()) {
        clearFolder(curPath);
        fs.rmdirSync(curPath);
      }
      else {
        fs.unlinkSync(curPath);
      }
    });
  }
}

function copyFolderSync(from, to) {
  fs.mkdirSync(to, { recursive: true });
  fs.readdirSync(from).forEach(element => {
    var lstat = fs.lstatSync(path.join(from, element));
    if (lstat.isDirectory()) {
      copyFolderSync(path.join(from, element), path.join(to, element));
    }
    else {
      fs.copyFileSync(path.join(from, element), path.join(to, element));
    }
  });
}

function isTextFile(filepath) {
  var pathObj = path.parse(filepath);
  if (['.txt', '.md', '.asc', '.csv', '.xml', '.text', '.yml']
    .includes(pathObj.ext))
    return true;

  return false;
}

function getVersion() {
  var version = "";
  var pjson = null;

  try {
    pjson = require('../package.json');
  }
  catch {
    return version;
  }

  const pversion = pjson.version;
  version = pversion ? `Mulberry ${pversion}` : "";
  return version;
}

module.exports = {
  env,
  randomString,
  slugify,
  isTextFile,
  getVersion,
  clearFolder,
  copyFolderSync,
  isSafeSlug,
  isSafeThemeName,
  isSafeCommentId,
  safeJoin,
  safeMediaName,
  isSafeMediaName,
  IMAGE_EXTENSIONS,
  MAX_UPLOAD_BYTES
};