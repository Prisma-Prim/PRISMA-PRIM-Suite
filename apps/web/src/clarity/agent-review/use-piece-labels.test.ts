import { describe, expect, it } from 'vitest';
import { resolveMessage } from '../../localization/messages';
import {
  agentReviewMessages,
  type AgentReviewMessageKey,
} from './agent-review.copy';
import { locatorLabel } from './use-piece-labels';

const english = (key: AgentReviewMessageKey) =>
  resolveMessage(agentReviewMessages, 'en', key);

describe('the place of a cited passage', () => {
  it.each([
    ['page:3', 'Page 3'],
    ['word/document.xml#paragraph:12', 'Paragraph 12'],
    ['word/document.xml#table:2/row:5', 'Table 2, row 5'],
    ['word/document.xml#textbox:1/paragraph:4', 'Text box 1, paragraph 4'],
    ['word/header2.xml#paragraph:1', 'Header 2 · Paragraph 1'],
    ['word/footer1.xml#table:1/row:1', 'Footer 1 · Table 1, row 1'],
    ['word/footnotes.xml#paragraph:7', 'Footnotes · Paragraph 7'],
    ['word/endnotes.xml#paragraph:2', 'Endnotes · Paragraph 2'],
    ['word/comments.xml#paragraph:1', 'Comments · Paragraph 1'],
  ])('names %s in words', (locator, label) => {
    expect(locatorLabel(english, locator)).toBe(label);
  });

  it.each(['page:0', 'sheet:1', 'word/document.xml#unknown:1', 'word/x.xml'])(
    'keeps a locator it does not know as received: %s',
    (locator) => {
      expect(locatorLabel(english, locator)).toBe(locator);
    },
  );
});
