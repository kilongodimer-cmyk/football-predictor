/**
 * Build de la version statique (GitHub Pages).
 *
 * Le site sur Pages n'a pas de serveur : le catalogue est figé dans
 * dist/data/catalog.json et les commandes passent par WhatsApp.
 * Les fichiers d'administration sont volontairement exclus.
 */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pub = path.join(root, 'public');
const dist = path.join(root, 'dist');
const dataDir = path.join(root, 'data');

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

await cp(pub, dist, {
  recursive: true,
  filter: (src) => !/\/(admin(\.html|\.css|\.js)?)$/.test(src)
});

const [catalog, shop] = await Promise.all([
  readFile(path.join(dataDir, 'products.json'), 'utf8').then(JSON.parse),
  readFile(path.join(dataDir, 'shop.json'), 'utf8').then(JSON.parse)
]);

await writeFile(path.join(dist, '.nojekyll'), '', 'utf8');
await mkdir(path.join(dist, 'data'), { recursive: true });
await writeFile(
  path.join(dist, 'data', 'catalog.json'),
  JSON.stringify({ shop, categories: catalog.categories, products: catalog.products }),
  'utf8'
);

console.log(`dist prêt : ${catalog.products.length} produits, ${catalog.categories.length} catégories`);
