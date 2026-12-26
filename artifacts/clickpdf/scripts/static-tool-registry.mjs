import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { isHumanReviewedToolSeoTranslation } from '../src/data/toolSeoQa.mjs';

function propertyName(property, source) {
  const name = property.name;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  return name ? name.getText(source).replace(/^['"]|['"]$/g, '') : '';
}

function readLiteral(node, source) {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
    return readLiteral(node.expression, source);
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map((item) => readLiteral(item, source));
  if (ts.isObjectLiteralExpression(node)) {
    const value = {};
    for (const item of node.properties) {
      if (ts.isPropertyAssignment(item)) {
        value[propertyName(item, source)] = readLiteral(item.initializer, source);
      }
    }
    return value;
  }
  if (ts.isNewExpression(node)) {
    return {
      __constructor: node.expression.getText(source),
      values: node.arguments?.map((argument) => readLiteral(argument, source)) ?? [],
    };
  }
  return undefined;
}

export async function readTypeScriptExport(sourcePath, exportName) {
  const sourceText = await readFile(sourcePath, 'utf8');
  const source = ts.createSourceFile(sourcePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let initializer;
  function visit(node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === exportName
    ) {
      initializer = node.initializer;
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!initializer) throw new Error(`Could not read ${exportName} from ${path.basename(sourcePath)}`);
  return readLiteral(initializer, source);
}

async function readPluginManifest(filePath) {
  const sourceText = await readFile(filePath, 'utf8');
  const source = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations = new Map();
  let defaultExpression;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      declarations.set(node.name.text, node.initializer);
    }
    if (ts.isExportAssignment(node)) defaultExpression = node.expression;
    ts.forEachChild(node, visit);
  }
  visit(source);

  let expression = defaultExpression;
  if (expression && ts.isIdentifier(expression)) expression = declarations.get(expression.text);
  if (!expression) {
    expression = declarations.get('plugin');
    if (!expression) return null;
  }
  const plugin = readLiteral(expression, source);
  if (!plugin?.id || !plugin?.slug || !plugin?.seo) return null;
  const seo = plugin.seo;
  return {
    id: plugin.id,
    slug: plugin.slug,
    title: plugin.title || seo.h1Title || plugin.slug,
    description: plugin.shortDescription || seo.metaDescription || '',
    seo: {
      ...seo,
      toolId: plugin.id,
      slug: plugin.slug,
      h1Title: seo.h1Title || plugin.title || plugin.slug,
      metaTitle: seo.metaTitle || `${plugin.title || plugin.slug} | ClickPDF`,
      metaDescription: seo.metaDescription || plugin.shortDescription || '',
      steps: seo.howToSteps || seo.steps || [],
      faqs: seo.faqs || [],
      benefits: seo.benefits || [],
    },
  };
}

export async function readActiveToolRegistry(appDir) {
  const dataDir = path.join(appDir, 'src', 'data');
  const toolsPath = path.join(dataDir, 'toolsData.ts');
  const seoPath = path.join(dataDir, 'toolSeoData.ts');
  const privacyPath = path.join(dataDir, 'toolPrivacyTranslations.ts');
  const translationsPath = path.join(appDir, 'src', 'i18n', 'translations.ts');
  const missingTranslationsPath = path.join(appDir, 'src', 'i18n', 'missingToolTranslations.ts');
  const toolSeoTranslationsPath = path.join(appDir, 'src', 'i18n', 'toolSeoContentTranslations.json');
  const toolSeoQaPath = path.join(appDir, 'src', 'i18n', 'toolSeoTranslationQa.json');
  const pluginDir = path.join(appDir, 'src', 'tools', 'plugins');
  const [baseTools, hiddenValue, seoObject, privacyTranslations, faqTemplateText, toolPageContent, toolTranslations, missingToolTranslations, toolSeoTranslationsText, toolSeoQaText] = await Promise.all([
    readTypeScriptExport(toolsPath, 'BASE_PDF_TOOLS'),
    readTypeScriptExport(toolsPath, 'HIDDEN_TOOL_IDS'),
    readTypeScriptExport(seoPath, 'TOOL_SEO_REGISTRY'),
    readTypeScriptExport(privacyPath, 'TOOL_PRIVACY_TRANSLATIONS'),
    readFile(path.join(dataDir, 'toolSeoFaqTemplates.json'), 'utf8'),
    readTypeScriptExport(path.join(dataDir, 'toolPageContent.ts'), 'TOOL_PAGE_CONTENT'),
    readTypeScriptExport(translationsPath, 'TOOL_TRANSLATIONS'),
    readTypeScriptExport(missingTranslationsPath, 'MISSING_TOOL_TRANSLATIONS'),
    readFile(toolSeoTranslationsPath, 'utf8'),
    readFile(toolSeoQaPath, 'utf8'),
  ]);
  const faqTemplates = JSON.parse(faqTemplateText);
  const toolSeoTranslations = JSON.parse(toolSeoTranslationsText);
  const toolSeoQa = JSON.parse(toolSeoQaText);
  if (!Array.isArray(toolSeoQa.entries)) {
    throw new Error('The localized tool SEO QA ledger must contain an entries array.');
  }
  const humanReviewedLocalesByTool = new Map();
  for (const entry of toolSeoQa.entries) {
    if (!isHumanReviewedToolSeoTranslation(entry)) continue;
    const locales = humanReviewedLocalesByTool.get(entry.tool) || [];
    locales.push(entry.locale);
    humanReviewedLocalesByTool.set(entry.tool, locales);
  }

  if (
    !Array.isArray(baseTools) ||
    !seoObject ||
    typeof seoObject !== 'object' ||
    !privacyTranslations?.en?.tools
  ) {
    throw new Error('Could not read the static PDF tool registry and SEO data.');
  }
  const hiddenIds = new Set(
    hiddenValue?.__constructor === 'Set' && Array.isArray(hiddenValue.values[0])
      ? hiddenValue.values[0]
      : [],
  );
  const seoById = new Map(
    Object.values(seoObject)
      .filter((seo) => seo?.toolId)
      .map((seo) => [seo.toolId, seo]),
  );

  let pluginFiles = [];
  try {
    pluginFiles = (await readdir(pluginDir))
      .filter((name) => name.endsWith('.tsx') && !name.startsWith('_') && !name.startsWith('.'))
      .sort();
  } catch {
    // The core registry remains available when the optional plugin directory is absent.
  }
  const pluginManifests = [];
  for (const fileName of pluginFiles) {
    const plugin = await readPluginManifest(path.join(pluginDir, fileName));
    if (plugin) {
      pluginManifests.push(plugin);
      seoById.set(plugin.id, plugin.seo);
    }
  }

  const publicTools = [
    ...baseTools.filter((tool) => tool?.id && !hiddenIds.has(tool.id)),
    ...pluginManifests.filter((plugin) => !hiddenIds.has(plugin.id)),
  ];

  return publicTools.map((tool) => {
    const seo = seoById.get(tool.id);
    if (!seo?.slug || !seo.steps?.length || !seo.faqs?.length) {
      throw new Error(`Public tool "${tool.id}" requires a canonical slug, HowTo steps, and FAQs.`);
    }
    const privacySummary = privacyTranslations.en.tools[tool.id];
    if (!privacySummary) {
      throw new Error(`Public tool "${tool.id}" has no English tool-specific privacy copy.`);
    }
    const faqToolName = (seo.h1Title || tool.title || 'ClickPDF')
      .split(/[—–|]/, 1)[0]
      .replace(/\b(online|free|100%|in-browser)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim() || 'ClickPDF';
    const pageContent = toolPageContent?.[tool.id];
    const localizedSeoContent = Object.fromEntries(
      Object.entries(toolSeoTranslations)
        .filter(([, translation]) => Boolean(translation?.tools?.[tool.id]))
        .map(([locale, translation]) => [locale, {
          labels: translation.labels,
          content: translation.tools[tool.id],
        }]),
    );
    const missingToolTitles = Object.fromEntries(
      Object.entries(missingToolTranslations || {})
        .filter(([, localeTools]) => Boolean(localeTools?.[tool.id]))
        .map(([locale, localeTools]) => [locale, localeTools[tool.id]]),
    );
    const localizedTitles = { ...missingToolTitles, ...(toolTranslations?.[tool.id] || {}) };
    const contentLimitedTool = ['crop', 'repair', 'compare', 'powerpoint-to-pdf'].includes(tool.id);
    if (contentLimitedTool) {
      for (const [locale, localized] of Object.entries(localizedSeoContent)) {
        if (!localizedTitles[locale]) localizedTitles[locale] = {};
        localizedTitles[locale] = {
          ...localizedTitles[locale],
      description: ['repair', 'powerpoint-to-pdf'].includes(tool.id)
        ? localizedTitles[locale].description
        : localized.content.steps?.[1]?.description
          || localized.content.intro
          || localizedTitles[locale].description
          || '',
        };
      }
    }
    const privacySummaries = Object.fromEntries(
      Object.entries(privacyTranslations)
        .map(([locale, translation]) => [locale, translation?.tools?.[tool.id]])
        .filter(([, summary]) => Boolean(summary)),
    );
    if (contentLimitedTool) {
      for (const [locale, localized] of Object.entries(localizedSeoContent)) {
        privacySummaries[locale] ||= localized.content.intro;
      }
    }
    return {
      id: tool.id,
      slug: seo.slug,
      toolLabel: tool.title || seo.h1Title,
      name: seo.h1Title || tool.title || seo.metaTitle,
      title: seo.metaTitle || tool.title,
      description: seo.metaDescription || tool.description || '',
      keywords: seo.keywords || '',
      badge: seo.badge || '',
      overviewHeading: seo.overviewHeading || '',
      overview: seo.overview || '',
      secondaryOverview: seo.secondaryOverview || '',
      introHeading: pageContent?.introHeading || '',
      intro: pageContent?.intro || '',
      privacyHighlight: seo.privacyHighlight || '',
      shortDescription: tool.description || '',
      privacySummary,
      privacySummaries,
      localizedTitles,
      localizedSeoContent,
      humanReviewedLocales: (humanReviewedLocalesByTool.get(tool.id) || []).filter(
        (locale) => Boolean(localizedSeoContent[locale] && localizedTitles[locale]),
      ),
      stepsHeading: pageContent?.stepsHeading || seo.stepsHeading,
      steps: pageContent?.steps || seo.steps,
      faqs: pageContent?.faqs || (tool.id === 'edit-metadata' && seo.faqs?.length
        ? seo.faqs
        : faqTemplates.faqs.map(({ question, answer }) => ({
        question: question.replaceAll('{toolName}', faqToolName),
        answer,
      }))),
      directAnswerLabel: faqTemplates.directAnswerLabel,
      directAnswerSecondSentence: faqTemplates.directAnswerSecondSentence,
      benefits: seo.benefits || [],
      relatedToolIds: seo.relatedToolIds || [],
    };
  });
}
