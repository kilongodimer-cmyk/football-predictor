/**
 * Build de la version statique (GitHub Pages).
 *
 * Le site sur Pages n'a pas de serveur : le catalogue est figé dans
 * dist/data/catalog.json et les commandes passent par WhatsApp.
 * Les fichiers d'administration sont volontairement exclus.
 */
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildCatalogData } from './build-catalog.mjs';

const root = path.resolve(import.meta.dirname, '..');
const pub = path.join(root, 'public');
const dist = path.join(root, 'dist');

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

await cp(pub, dist, {
  recursive: true,
  filter: (src) => !/\/(admin(\.html|\.css|\.js)?)$/.test(src)
});

const catalogJson = await buildCatalogData();
const { products, categories } = JSON.parse(catalogJson);

await writeFile(path.join(dist, '.nojekyll'), '', 'utf8');
await mkdir(path.join(dist, 'data'), { recursive: true });
await writeFile(path.join(dist, 'data', 'catalog.json'), catalogJson, 'utf8');

console.log(`dist prêt : ${products.length} produits, ${categories.length} catégories`);
