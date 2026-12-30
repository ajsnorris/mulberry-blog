#!/usr/bin/env node
const builder = require('./lib/builder.js');

function cliProcess(input) {
  var command = input.length > 0 ? input[0] : null;

  if (command == 'init') {
    builder.makeApp();
  }
  else if (command == 'start') {
    require('child_process').fork('index.js');
  }
  else if (command == 'build') {
    builder.build();
  }
  else if (command == 'update') {
    builder.makeApp();
  }
  else if (command == 'create-user') {
    createUser(input[1]);
  }
  else {
    console.log('Invalid command');
  }
}

function createUser(username) {
  if (!username) {
    console.log('Usage: mulberrypress create-user <username>');
    process.exit(1);
  }

  var password = process.env['MULBERRYPRESS_ADMIN_PASSWORD'] || process.env['SMOLPRESS_ADMIN_PASSWORD'];
  if (!password) {
    console.log('Set MULBERRYPRESS_ADMIN_PASSWORD to the new admin password');
    process.exit(1);
  }

  var users = require('./lib/users.js');
  if (!users.empty()) {
    console.log('An admin user already exists');
    process.exit(1);
  }

  if (!users.create(username.trim(), password)) {
    console.log('Could not create admin user');
    process.exit(1);
  }

  console.log('Admin user created');
}

cliProcess(process.argv.slice(2));