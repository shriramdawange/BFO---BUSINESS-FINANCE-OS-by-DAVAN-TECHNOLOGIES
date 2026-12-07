import { runSeed, runSeedIfEmpty } from '../src/lib/seed';

const force = process.argv.includes('--force');
if (force) {
  runSeed();
} else {
  runSeedIfEmpty();
  console.log('Database already seeded (use --force to reseed).');
}
