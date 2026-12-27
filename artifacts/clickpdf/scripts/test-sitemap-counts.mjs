import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { readActiveToolRegistry } from './static-tool-registry.mjs';
import { setGeneratedSitemapComment } from './sitemap-summary.mjs';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(appDir, 'public');
const sitemap = await readFile(path.join(publicDir, 'sitemap.xml'), 'utf8');
const activeTools = await readActiveToolRegistry(appDir);
const legalPages = JSON.parse(await readFile(path.join(appDir, 'src/data/legalPages.json'), 'utf8'));
const blogDir = path.join(appDir, 'src/blogs');

function sitemapLocations(xml) {
  return [...xml.matchAll(/<loc>([\s\S]*?)<\/loc>/g)].map((match) => decodeXml(match[1].trim()));
}

function decodeXml(value) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function readFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  return Object.fromEntries(match[1].split(/\r?\n/).flatMap((line) => {
    const separator = line.indexOf(':');
    if (separator <= 0) return [];
    const key = line.slice(0, separator).trim().toLowerCase().replace(/[\s_-]+/g, '');
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) value = value.slice(1, -1);
    return [[key, value]];
  }));
}

function articlePath(meta) {
  const candidate = typeof meta.routepath === 'string' ? meta.routepath.trim() : '';
  if (
    candidate.startsWith('/') &&
    !candidate.startsWith('//') &&
    !/[?#]/.test(candidate) &&
    !candidate.split('/').some((segment) => segment === '..' || segment === '.')
  ) {
    return `/${candidate.split('/').filter(Boolean).join('/')}/`;
  }
  return `/blog/${encodeURIComponent(meta.slug)}/`;
}

test('sitemap summary distinguishes public tool IDs from generated route URLs', async () => {
  const locations = sitemapLocations(sitemap);
  const alternateUrls = [...sitemap.matchAll(/<xhtml:link\b[^>]*\bhref="([^"]+)"/g)]
    .map((match) => decodeXml(match[1]));
  const publishedArticleUrls = [...locations, ...alternateUrls];
  assert.ok(
    publishedArticleUrls.every((url) => !new URL(url).pathname.includes('-ja-ja')),
    'sitemap locations and alternates never expose malformed -ja-ja slugs',
  );
  const locationSet = new Set(locations);
  const toolRoutes = locations.filter((location) =>
    /^https:\/\/www\.clickpdf\.net\/(?:[a-z]{2}\/)?tools\/[^/]+\/$/.test(location),
  );
  const localizedToolRoutes = toolRoutes.filter((location) =>
    /^https:\/\/www\.clickpdf\.net\/[a-z]{2}\/tools\//.test(location),
  );
  const expectedLocalizedRouteCount = activeTools.reduce(
    (count, tool) => count + tool.humanReviewedLocales.length,
    0,
  );
  const comment = sitemap.match(/<!--\s*Generated sitemap:[\s\S]*?-->/)?.[0] || '';

  assert.equal(new Set(locations).size, locations.length, 'sitemap URL locations remain unique');
  assert.equal(toolRoutes.length, activeTools.length + expectedLocalizedRouteCount);
  assert.equal(localizedToolRoutes.length, expectedLocalizedRouteCount);
  assert.match(
    comment,
    new RegExp(
      `including ${activeTools.length} public tools and ${toolRoutes.length} tool route URLs \\(${localizedToolRoutes.length} localized routes\\)`,
    ),
  );

  const blogFiles = (await readdir(blogDir)).filter((name) => name.endsWith('.md'));
  const expectedBlogUrls = await Promise.all(blogFiles.map(async (name) => {
    const metadata = readFrontmatter(await readFile(path.join(blogDir, name), 'utf8'));
    assert.ok(metadata.slug && metadata.title, `${name} has source metadata for a published article`);
    assert.ok(!metadata.slug.endsWith('-ja-ja'), `${name} has no malformed -ja-ja slug`);
    return {
      locale: metadata.locale || 'en',
      url: `https://www.clickpdf.net${articlePath(metadata)}`,
    };
  }));
  const indexableBlogUrls = expectedBlogUrls
    .filter(({ locale }) => locale === 'en')
    .map(({ url }) => url);
  const expectedToolUrls = activeTools.flatMap((tool) => [
    `https://www.clickpdf.net/tools/${encodeURIComponent(tool.slug)}/`,
    ...tool.humanReviewedLocales.map((locale) =>
      `https://www.clickpdf.net/${locale}/tools/${encodeURIComponent(tool.slug)}/`,
    ),
  ]);
  const expectedSharedUrls = [
    'https://www.clickpdf.net/',
    'https://www.clickpdf.net/tools/',
    'https://www.clickpdf.net/faq/',
    'https://www.clickpdf.net/batch/',
    'https://www.clickpdf.net/blog/',
    ...legalPages.map((page) => `https://www.clickpdf.net${page.path}`),
  ];
  const expectedUrls = [...expectedToolUrls, ...indexableBlogUrls, ...expectedSharedUrls].sort();
  const actualUrls = [...locations].sort();
  assert.equal(new Set(expectedUrls).size, expectedUrls.length, 'source registries do not define duplicate canonical URLs');
  assert.deepEqual(actualUrls, expectedUrls, 'sitemap locations exactly match active tools, source articles, and shared pages');
  for (const tool of activeTools) {
    for (const locale of Object.keys(tool.localizedSeoContent || {})) {
      if (tool.humanReviewedLocales.includes(locale)) continue;
      const localizedUrl = `https://www.clickpdf.net/${locale}/tools/${encodeURIComponent(tool.slug)}/`;
      assert.ok(!locationSet.has(localizedUrl), `${localizedUrl} stays out of the sitemap until reviewed`);
      assert.ok(
        !sitemap.includes(`href="${localizedUrl}"`),
        `${localizedUrl} stays out of all sitemap alternate sets until reviewed`,
      );
    }
  }

  const articleBlocks = sitemap.match(/  <url>[\s\S]*?<\/url>/g)
    .filter((block) => /<changefreq>monthly<\/changefreq>/.test(block));
  const blogPrefixArticleCount = indexableBlogUrls.filter((url) =>
    new URL(url).pathname.startsWith('/blog/'),
  ).length;
  const blogPrefixLocCount = locations.filter((url) =>
    new URL(url).pathname.startsWith('/blog/'),
  ).length;
  assert.equal(articleBlocks.length, indexableBlogUrls.length, 'only English Markdown posts have a monthly sitemap entry');
  assert.ok(
    articleBlocks.every((block) => indexableBlogUrls.includes(decodeXml(block.match(/<loc>([\s\S]*?)<\/loc>/)?.[1]?.trim() || ''))),
    'monthly sitemap entries use English source article canonical routes, including custom root-level routes',
  );
  assert.equal(
    blogPrefixLocCount,
    blogPrefixArticleCount + 1,
    'the /blog/ prefix count includes the blog index; custom article routes are counted by source entries, not URL prefix',
  );
  assert.ok(
    locationSet.has('https://www.clickpdf.net/blog/'),
    'the blog index is counted separately from Markdown article entries',
  );
  assert.match(
    comment,
    new RegExp(`${indexableBlogUrls.length} indexable English blog posts out of ${expectedBlogUrls.length} Markdown articles`),
    'the generated summary distinguishes indexable English posts from all source articles',
  );
  assert.match(
    comment,
    new RegExp(`${locations.length} URLs`),
    'the generated summary URL total equals the actual <loc> count',
  );
});

test('changing the generated summary comment leaves all sitemap locations and uniqueness unchanged', () => {
  const before = sitemapLocations(sitemap);
  const changedSummary = setGeneratedSitemapComment(
    sitemap,
    '<!-- Generated sitemap: regression sentinel. -->',
  );
  const after = sitemapLocations(changedSummary);

  assert.deepEqual(after, before, 'the <loc> URL sequence is unchanged by summary replacement');
  assert.equal(new Set(after).size, after.length, 'the sitemap remains unique after summary replacement');
});
