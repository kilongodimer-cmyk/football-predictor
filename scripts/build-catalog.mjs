/**
 * Instantané du catalogue pour la version statique.
 *
 * GitHub Pages sert le dossier `public/` (build_type legacy). Sans serveur,
 * la boutique lit ce fichier et envoie les commandes par WhatsApp.
 * Il doit rester synchronisé avec `data/products.json` et `data/shop.json` :
 * c'est le rôle de `npm run build:catalog`.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');

export const CATALOG_PATH = path.join(root, 'public', 'data', 'catalog.json');

export async function buildCatalogData() {
  const [catalog, shop] = await Promise.all([
    readFile(path.join(root, 'data', 'products.json'), 'utf8').then(JSON.parse),
    readFile(path.join(root, 'data', 'shop.json'), 'utf8').then(JSON.parse)
  ]);
  return `${JSON.stringify({ shop, categories: catalog.categories, products: catalog.products }, null, 2)}\n`;
}

export async function writeCatalogSnapshot(target = CATALOG_PATH) {
  const data = await buildCatalogData();
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, data, 'utf8');
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await writeCatalogSnapshot();
  const { products, categories } = JSON.parse(await buildCatalogData());
  console.log(`catalogue statique prêt : ${products.length} produits, ${categories.length} catégories`);
}
