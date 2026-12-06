import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
const profile = process.env.PROFILE;
if (!profile) throw new Error('Set PROFILE to a Chrome profile with the model cached');
const pageHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Example article</title>
<style>body{font-family:Georgia,serif;max-width:720px;margin:48px auto;padding:0 24px;line-height:1.65;color:#222}h1{font-size:40px;line-height:1.1;letter-spacing:-.03em;margin:0 0 8px}.meta{color:#888;font-size:13px;margin-bottom:28px}p{font-size:17px}a{color:#0f766e}</style></head>
<body><article><h1>Hello world</h1><div class="meta">A tiny example page</div>
<p>Click <a href="#here">here</a> to continue. This paragraph demonstrates how links and inline formatting survive translation.</p>
<ul><li>First item</li><li>Second item</li></ul></article></body></html>`;
const server=createServer((req,res)=>{if(req.url==='/page'){res.writeHead(200,{'Content-Type':'text/html'});res.end(pageHtml);}else{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r)); const base=`http://127.0.0.1:${server.address().port}`;
const context=await chromium.launchPersistentContext(profile,{channel:'chromium',headless:true,args:[`--disable-extensions-except=${resolve('dist')}`,`--load-extension=${resolve('dist')}`,'--no-first-run','--allow-chrome-scheme-url']});
const internals=await context.newPage();await internals.goto('chrome://extensions-internals');
const hy=(await internals.evaluate(()=>JSON.parse(document.body.innerText))).find(e=>e.name?.includes('Hy Translate'));
await internals.close();
const popup=await context.newPage();await popup.setViewportSize({width:388,height:600});await popup.goto(`chrome-extension://${hy.id}/popup.html`);await popup.waitForTimeout(400);
let card=await popup.locator('#model-card').innerText();
if(!card.includes('Local model ready')){await popup.locator('#model-actions button').first().click();for(let i=0;i<60;i++){await popup.waitForTimeout(1000);card=await popup.locator('#model-card').innerText();if(card.includes('Local model ready'))break;}}
await popup.fill('#quick-input','Hello world. This is private, on-device translation.');
await popup.click('#quick-translate');
for(let i=0;i<60;i++){await popup.waitForTimeout(1000);const txt=await popup.locator('#quick-result-text').innerText();if(txt&&!(await popup.locator('#quick-result-text.hy-cursor').count()))break;}
await popup.locator('#quick-result').scrollIntoViewIfNeeded();
await popup.waitForTimeout(300);
await popup.addStyleTag({content:'.hy-popup{max-height:none!important;height:auto!important}.hy-scroll{overflow:visible!important}body{overflow:visible!important;height:auto!important}'});
await popup.setViewportSize({width:388,height:900});
await popup.evaluate(() => { const scroller = document.querySelector('.hy-scroll'); if (scroller) scroller.scrollTop = 0; window.scrollTo(0,0); });
await popup.waitForTimeout(200);
await popup.screenshot({path:'docs/popup.png', fullPage:true});
const options=await context.newPage();await options.goto(`chrome-extension://${hy.id}/options.html`);await options.waitForTimeout(500);await options.screenshot({path:'docs/options.png',fullPage:true});
const page=await context.newPage();await page.setViewportSize({width:1100,height:760});await page.goto(`${base}/page`);await page.waitForFunction(()=>document.documentElement.dataset.hyTranslateInstalled==='1');
await page.evaluate(()=>{const h=document.querySelector('h1');const r=document.createRange();r.selectNodeContents(h);const s=getSelection();s.removeAllRanges();s.addRange(r);h.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));});
await page.waitForTimeout(300);await page.locator('#hy-translate-root .hy-trigger').click();for(let i=0;i<60;i++){await page.waitForTimeout(500);const txt=await page.locator('#hy-translate-root .hy-result').innerText();if(txt&&txt!=='Select text, then translate.'&&!(await page.locator('#hy-translate-root .hy-result.hy-cursor').count()))break;}
await page.waitForTimeout(300);await page.screenshot({path:'docs/selection.png',fullPage:false});
console.log('screenshots written');
await context.close();server.close();
