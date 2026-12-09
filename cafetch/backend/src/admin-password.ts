import { hashAdminPassword } from './admin';

const password = process.env.ADMIN_PASSWORD;

if (!password) {
  throw new Error('Set ADMIN_PASSWORD in the environment for this one-shot command.');
}

void hashAdminPassword(password).then((hash) => {
  console.log(hash);
});
