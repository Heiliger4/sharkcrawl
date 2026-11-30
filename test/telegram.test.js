import { test } from "node:test";
import assert from "node:assert/strict";
import { parseChannelPage, postMarkdown, telegramChannel } from "../src/telegram.js";

// Shaped like https://t.me/s/<channel>: two posts, the newer one with a link preview.
const html = `
<meta property="og:title" content="Scholarship News">
<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message js-widget_message" data-post="scholarnews/101">
  <div class="tgme_widget_message_bubble">
    <div class="tgme_widget_message_photo_wrap" style="x"></div>
    <div class="tgme_widget_message_text js-message_text" dir="auto"><b>DAAD Scholarship 2027</b><br/>Deadline: 15 March &amp; fully funded.<br/><a href="https://example.org/daad" target="_blank">Apply here</a></div>
    <div class="tgme_widget_message_footer"><span class="tgme_widget_message_views">1.2K</span><time datetime="2026-11-20T09:00:00+00:00">Nov 20</time></div>
  </div>
</div></div>
<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message js-widget_message" data-post="scholarnews/102">
  <div class="tgme_widget_message_bubble">
    <div class="tgme_widget_message_text js-message_text" dir="auto">Chevening is open <div class="nested">for 2027</div> now</div>
    <a class="tgme_widget_message_link_preview" href="https://www.chevening.org/apply"><div class="link_preview_site_name">Chevening</div><div class="link_preview_title">Apply for Chevening</div><div class="link_preview_description">UK government scholarships</div></a>
    <time datetime="2026-11-21T09:00:00+00:00">Nov 21</time>
  </div>
</div></div>
<a class="tme_messages_more js-messages_more" data-before="101" href="/s/scholarnews?before=101"></a>`;

test("channel addresses are recognised, invite links and other t.me pages are not", () => {
  assert.equal(telegramChannel("https://t.me/scholarnews"), "scholarnews");
  assert.equal(telegramChannel("https://t.me/s/scholarnews"), "scholarnews");
  assert.equal(telegramChannel("https://t.me/scholarnews/101"), "scholarnews");
  assert.equal(telegramChannel("https://telegram.me/scholarnews?x=1"), "scholarnews");
  assert.equal(telegramChannel("https://t.me/+AbCdEf123"), null);
  assert.equal(telegramChannel("https://t.me/joinchat/AbCdEf"), null);
  assert.equal(telegramChannel("https://example.com/scholarnews"), null);
});

test("a channel page becomes posts with text, links, date, preview and media", () => {
  const page = parseChannelPage(html);
  assert.equal(page.title, "Scholarship News");
  assert.equal(page.before, 101);
  assert.deepEqual(page.posts.map((p) => p.url), ["https://t.me/scholarnews/101", "https://t.me/scholarnews/102"]);
  const [first, second] = page.posts;
  assert.equal(first.text, "DAAD Scholarship 2027\nDeadline: 15 March & fully funded.\n[Apply here](https://example.org/daad)");
  assert.equal(first.date, "2026-11-20T09:00:00+00:00");
  assert.deepEqual(first.media, ["a photo"]);
  assert.equal(second.text, "Chevening is open for 2027\n now");
  assert.equal(second.preview, "Chevening\nApply for Chevening\nUK government scholarships");
  assert.equal(second.previewUrl, "https://www.chevening.org/apply");

  const md = postMarkdown(first, page.title);
  assert.match(md, /^# Telegram post https:\/\/t\.me\/scholarnews\/101/);
  assert.match(md, /Channel: Scholarship News \(@scholarnews\)/);
  assert.match(md, /Attached: a photo/);
});
