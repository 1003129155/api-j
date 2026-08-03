const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { SpringAnalyzer } = require('../out/analyzer/SpringAnalyzer');
const { compileTest } = require('../out/draft/TestPublisher');
const { describeMethodName, draftLanguageInstruction, parseLocale } = require('../out/i18n/Locale');
const { currentUiText, uiText } = require('../out/i18n/UiText');

test('supports normalized Chinese, English, and Japanese locale values', () => {
  assert.equal(parseLocale('zh'), 'zh-CN');
  assert.equal(parseLocale('en-US'), 'en-US');
  assert.equal(parseLocale('ja'), 'ja-JP');
  assert.throws(() => parseLocale('fr-FR'), /API_J_LOCALE_INVALID/);
});

test('provides complete runtime UI text for Chinese, English, and Japanese', () => {
  for (const locale of ['zh-CN', 'en-US', 'ja-JP']) {
    assert.equal(typeof uiText(locale).previewTitle, 'string');
    assert.equal(typeof uiText(locale).syncComplete, 'function');
  }
  assert.equal(currentUiText('fr-FR').previewTitle, uiText('en-US').previewTitle);
});

test('localizes method-name fallbacks without translating source identifiers', () => {
  assert.equal(describeMethodName('getUserProfile', 'zh-CN'), '获取UserProfile');
  assert.equal(describeMethodName('getUserProfile', 'en-US'), 'Get User Profile');
  assert.equal(describeMethodName('getUserProfile', 'ja-JP'), 'User Profileを取得');
  assert.match(draftLanguageInstruction('zh-CN'), /简体中文/);
  assert.match(draftLanguageInstruction('en-US'), /English/);
  assert.match(draftLanguageInstruction('ja-JP'), /日本語/);
});

test('Spring analysis uses the configured locale only for missing source descriptions', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-i18n-'));
  try {
    await fs.writeFile(path.join(root, 'UserController.java'), `
      package example;
      import org.springframework.web.bind.annotation.*;
      @RestController
      class UserController {
        @GetMapping("/users/{id}")
        public String getUserProfile(@PathVariable String id) { return id; }

        @ApiOperation(value = "固定描述")
        @GetMapping("/documented")
        public String findDocumentedUser() { return "ok"; }
      }
    `, 'utf8');
    const analyzer = new SpringAnalyzer();
    const summaries = {};
    const documented = {};
    for (const locale of ['zh-CN', 'en-US', 'ja-JP']) {
      const result = await analyzer.analyze(root, { locale });
      summaries[locale] = result.project.operations.find((item) => item.javaMethod === 'getUserProfile').summary;
      documented[locale] = result.project.operations.find((item) => item.javaMethod === 'findDocumentedUser').summary;
    }
    assert.deepEqual(summaries, {
      'zh-CN': '获取UserProfile',
      'en-US': 'Get User Profile',
      'ja-JP': 'User Profileを取得',
    });
    assert.deepEqual(documented, { 'zh-CN': '固定描述', 'en-US': '固定描述', 'ja-JP': '固定描述' });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('test compiler localizes missing assertion descriptions in all three languages', () => {
  const expected = {
    'zh-CN': 'AI 草稿状态码断言',
    'en-US': 'AI draft status assertion',
    'ja-JP': 'AIドラフトのステータスコードアサーション',
  };
  for (const locale of Object.keys(expected)) {
    const compiled = compileTest({
      schemaVersion: 1,
      draftId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      status: 'staged',
      locale,
      source: { kind: 'ai' },
      generatedAt: '2026-08-02T00:00:00.000Z',
      request: {
        name: 'request', method: 'GET', url: '{{baseUrl}}/users',
        assertions: [{ kind: 'status', status: 200 }],
      },
    });
    assert.equal(compiled.runtime.assertions[0].description, expected[locale]);
  }
});
