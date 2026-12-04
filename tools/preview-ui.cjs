const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const playwrightModule = process.env.PLAYWRIGHT_MODULE || 'playwright';
const expectedVersion = require('../package.json').devDependencies.playwright;
const actualVersion = require(playwrightModule + '/package.json').version;
if (actualVersion !== expectedVersion) {
  throw new Error('Expected Playwright ' + expectedVersion + ', found ' + actualVersion + '. Run npm ci.');
}
const { chromium, firefox, webkit } = require(playwrightModule);

const root = path.resolve(__dirname, '../docs');
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.png':'image/png', '.txt':'text/plain' };
const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://127.0.0.1');
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
    const contents=await fs.readFile(file);
    response.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control':'no-store' });
    response.end(contents);
  } catch { if (!response.headersSent) response.writeHead(404); response.end(); }
});

const sizes = ['20','50','100','500','1000','2000'];
const sections = [
  ['info','Detail provozovny'],['register','Autom. Po dnech'],['users','Uživatelé'],
  ['settlement','Denní vyúčtování'],['cash','Pokladní kniha'],['movements','Příjem výdej'],
  ['safe','Trezor'],['cashiers','Pokladníci'],['overview','Přehled Multi'],
];
const storageKey = 'mpadmin-preview:data:v1';
const state = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
const pageSize = page => page.locator('.venue-main select[aria-label="Řádků na stránku"]');
const heading = page => page.locator('.venue-heading h1');
const section = (page, key) => page.locator('.venue-sidebar [data-type="'+key+'"]').click();
async function openVenue(page,id) {
  await page.locator('.web-navigation [data-view=venues]').click();
  await page.locator('[data-action=open-venue][data-venue="'+id+'"]').first().click();
}
async function selectAll(page, field) {
  await field.click({position:{x:4,y:5}});
  const selection=await field.evaluate(el=>[el.selectionStart,el.selectionEnd,el.value.length]);
  assert.deepEqual(selection,[0,selection[2],selection[2]]);
}
async function inputChecks(page, field, alert, valid, invalid) {
  await selectAll(page,field);
  await field.fill('');
  await field.press('Tab');
  assert.equal(await field.inputValue(),'0');
  await field.fill(invalid);
  assert.equal(await field.getAttribute('aria-invalid'),'true');
  assert.equal(await alert.isVisible(),true);
  await field.fill(valid);
  assert.equal(await alert.isVisible(),false,JSON.stringify(await field.evaluate(el=>({key:el.dataset.entry,value:el.value,invalid:[...el.closest('section').querySelectorAll('[aria-invalid=true]')].map(i=>[i.dataset.entry,i.value])}))));
}
async function startWindows(page,id,{update=false,nick}={}) {
  await page.locator('.mode-switch [data-mode=windows]').click();
  await page.locator('[data-action=start-windows]').click();
  if(await page.locator('#utility[open]').count()){
    await page.locator(update?'#utility [data-action=confirm-utility]':'#utility [data-action=start-without-update]').click();
  }
  await page.locator('#login-form').waitFor();
  if(nick)await page.locator('#login-form [name=nick]').fill(nick);
  await page.locator('#login-form button[type=submit]').click();
  if(id){
    await page.locator('#windows-venue').selectOption(id);
    await page.locator('#utility [data-action=windows-select]').click();
  }
  await page.locator('.windows-menu').waitFor();
  assert.equal(await page.locator('[data-action=windows-options]').count(),0);
}

async function webChecks(page,base) {
  await page.goto(base);
  for(const view of ['venues','machines','cash','monthly','overview','safes','exports']){
    await page.locator('.web-navigation [data-view='+view+']').click();
    assert.ok((await page.locator('.web-content').innerText()).trim().length>20,view);
  }
  await openVenue(page,'demo-large');
  assert.equal(await page.locator('.venue-sidebar .venue-card').count(),1);
  assert.equal(await page.locator('.venue-main .venue-card').count(),0);
  for(const [key,title] of sections){
    await section(page,key);
    assert.equal(await heading(page).innerText(),title);
    assert.deepEqual(await pageSize(page).locator('option').allTextContents(),key==='info'?[]:sizes);
  }
  await section(page,'register');
  assert.equal(await page.locator('.machine-register tbody tr').count(),20);
  const first=await page.locator('.machine-register tbody tr').first().innerText();
  await page.locator('[data-action=detail-page]:enabled').last().click();
  assert.notEqual(await page.locator('.machine-register tbody tr').first().innerText(),first);
  await pageSize(page).selectOption('50');
  assert.equal(await page.locator('.machine-register tbody tr').count(),50);
  await pageSize(page).selectOption('1000');
  assert.equal(await page.locator('.machine-register tbody tr').count(),500);
  await section(page,'cash');assert.equal(await pageSize(page).inputValue(),'20');
  await section(page,'register');assert.equal(await pageSize(page).inputValue(),'1000');
  await pageSize(page).selectOption('20');
  const icon=page.locator('.venue-main [data-action=export][data-format=xls]');
  await page.mouse.move(0,0);
  await icon.hover();
  const tooltip=page.locator('.venue-help-tooltip');
  await tooltip.waitFor();const rect=await tooltip.boundingBox();
  assert.ok(rect.x>=0&&rect.x+rect.width<=page.viewportSize().width+1);
  await openVenue(page,'demo-small');
  await page.locator('.venue-commands [data-action=new-settlement]').click();
  const machineAlert=page.locator('#settlement-number-feedback');
  for(const key of ['inEnd','outEnd','money']){
    const field=page.locator('#edit-machines input[data-entry='+key+']').first();
    const value=await field.inputValue();
    await inputChecks(page,field,machineAlert,value,'12,5');
  }
  const start=page.locator('#edit-machines input[data-entry=inStart]').first();
  await start.click();await page.locator('#utility .start-confirm-actions [data-action=close-utility]').click();
  assert.equal(await start.evaluate(el=>el.readOnly),true);
  await start.click();await page.locator('#utility .start-confirm-actions [data-action=confirm-utility]').click();
  assert.equal(await start.evaluate(el=>el.readOnly),false);
  await start.press('Tab');assert.equal(await start.evaluate(el=>el.readOnly),true);
  await page.locator('#editor [data-action=settlement-tab][data-view=adjustments]').first().click();
  for(const key of ['income','expense']){
    const field=page.locator('#edit-adjustments input[data-entry='+key+']').first();
    await inputChecks(page,field,page.locator('#settlement-amount-feedback'),'123,45','abc');
  }
}

async function largeChecks(page,base) {
  await page.goto(base);
  await openVenue(page,'demo-large');
  await page.locator('.venue-commands [data-action=new-settlement]').click();
  assert.equal(await page.locator('#edit-machines tbody tr').count(),500);
  const last=page.locator('#edit-machines tr[data-row="499"] input[data-entry=inEnd]');
  const before=await state(page);
  const value=await last.inputValue();
  await last.fill('abc');await page.locator('#editor button[type=submit]').click();
  await page.locator('#editor-error').waitFor();
  assert.deepEqual(await state(page),before);
  await last.fill(String(Number(value)+100));
  const end=page.locator('#date-to');const next=new Date((await end.inputValue())+'T00:00:00Z');
  next.setUTCDate(next.getUTCDate()+1);
  await page.locator('#date-to-display').click();
  await page.locator('.date-popup td [data-calendar-day="'+next.toISOString().slice(0,10)+'"]').click();
  await page.locator('#editor [data-action=settlement-tab][data-view=adjustments]').first().click();
  const incomes=page.locator('#edit-adjustments tr[data-row="0"] input[data-entry=income]');
  assert.equal(await incomes.count(),2);
  await incomes.nth(0).fill('123,45');await incomes.nth(1).fill('12,34');
  await page.locator('#editor button[type=submit]').click();
  await page.locator('#editor[open]').waitFor({state:'hidden'});
  const saved=(await state(page)).settlements.at(-1);
  assert.equal(saved.rows.length,500);
  assert.equal(saved.adjustments[0].income,12345);
  assert.equal(saved.additionalAdjustments[saved.to][0].income,1234);
  assert.equal(saved.rows.at(-1).inEnd,(Number(value)+100)*100);
  await page.reload();await openVenue(page,'demo-large');await section(page,'settlement');
  await page.locator('.venue-main [data-action=edit-settlement][data-id="'+saved.id+'"]').click();
  assert.equal(await last.inputValue(),String(Number(value)+100));
  await page.locator('#editor [data-action=settlement-tab][data-view=adjustments]').first().click();
  assert.deepEqual(await incomes.evaluateAll(fields=>fields.map(field=>field.value)),['123,45','12,34']);
  await page.locator('#editor [data-action=close-editor]').click();
  for(const [action,signature] of [['export','d0cf11e0a1'],['pdf-export','255044462d']]){
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('.venue-main [data-action='+action+']').first().click()]);
    const bytes=await fs.readFile(await download.path());
    assert.equal(bytes.subarray(0,5).toString('hex'),signature);
    assert.ok(bytes.length>1000);
  }
}

async function windowsChecks(page,base) {
  await page.goto(base);
  await startWindows(page,'demo-small',{update:true});
  await page.locator('[data-action=toggle-online]').click();
  await page.locator('.native-list-toolbar [data-action=new-settlement]').click();
  assert.equal(await page.locator('#edit-machines tbody tr').count(),6);
  await page.locator('#editor [data-action=native-minimize]').click();
  await page.locator('.native-list-toolbar [data-action=new-settlement]').click();
  assert.equal(await page.locator('#native-windows-menu [data-action=native-activate]').count(),1);
  const cell=page.locator('#edit-machines tr[data-row="0"] td:has(input[data-entry=inEnd])');
  const value=await cell.locator('input').inputValue();
  await cell.click();await page.keyboard.type(String(Number(value)+100));await page.keyboard.press('Enter');
  await page.locator('#editor button[type=submit]').click();
  await page.locator('#editor[open]').waitFor({state:'hidden'});
  const pending=await state(page);
  assert.ok(pending.queue.length>0);
  await page.locator('[data-action=synchronize]').click();
  assert.match(await page.locator('#status').innerText(),/offline/);
  assert.deepEqual((await state(page)).queue,pending.queue);
  await page.locator('.mode-switch [data-mode=web]').click();
  await openVenue(page,'demo-small');await section(page,'settlement');
  const before=await page.locator('.venue-main table tbody tr').first().innerText();
  await page.locator('.mode-switch [data-mode=windows]').click();
  await page.locator('[data-action=toggle-online]').click();await page.locator('[data-action=synchronize]').click();
  await page.waitForFunction(()=>document.querySelector('.windows-status strong')?.textContent==='0');
  assert.equal(await page.locator('#status').innerText(),'Data byla odeslána na server.');
  const sent=await state(page);
  assert.equal(sent.queue.length,0);
  await page.locator('[data-action=synchronize]').click();
  assert.deepEqual(await state(page),sent);
  await page.locator('.mode-switch [data-mode=web]').click();await section(page,'settlement');
  assert.notEqual(await page.locator('.venue-main table tbody tr').first().innerText(),before);
  await page.locator('.mode-switch [data-mode=windows]').click();
  await page.locator('[data-action=close-windows]').click();
  await page.locator('.web-navigation').waitFor();
  await startWindows(page,null,{nick:'demo-pokladník'});
  assert.match(await page.locator('.windows-shell>.window-caption').innerText(),/Malá provozovna/);
}

async function administrationChecks(page,base) {
  await page.goto(base);
  await openVenue(page,'demo-small');await section(page,'register');
  await page.locator('[data-action=admin-import]').click();
  await page.locator('#import-count [name=count]').fill('4');
  await page.locator('#import-count button[type=submit]').click();
  const field=(index,key)=>page.locator(`#import-batch [data-index="${index}"][data-key="${key}"]`);
  for(let i=0;i<4;i++){
    assert.equal(await field(i,'order').inputValue(),String(i+1));
    assert.equal(await field(i,'number').inputValue(),String(i+1));
    assert.equal(await field(i,'initialIn').inputValue(),'0');
    assert.equal(await field(i,'initialOut').inputValue(),'0');
  }
  await field(0,'order').fill('71');assert.equal(await field(0,'number').inputValue(),'71');
  await field(0,'number').fill('512');await field(0,'order').fill('72');assert.equal(await field(0,'number').inputValue(),'512');
  await field(1,'type').selectOption('VHP');assert.equal(await field(3,'type').inputValue(),'VHP');
  const paste=async(locator,value)=>locator.evaluate((element,text)=>{const clipboardData=new DataTransfer();clipboardData.setData('text/plain',text);element.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData}));},value);
  await paste(field(0,'note'),'"Řádek ""A""\ndruhý řádek"');
  assert.equal(await field(0,'note').inputValue(),'Řádek "A"\ndruhý řádek');
  await field(3,'initialIn').fill('1,5');
  const before=await state(page);await page.locator('#import-batch button[type=submit]').click();
  await page.locator('#import-error').waitFor();assert.deepEqual(await state(page),before);
  await field(3,'initialIn').fill('123456');
  await page.locator('#import-batch button[type=submit]').click();
  await page.locator('#utility [data-action=close-utility]').last().click();
  assert.equal((await state(page)).machines['demo-small'].length,10);
  for(const key of ['users','catalogs','archive','sms','email','applications']){
    await page.locator('[data-target=applications-menu]').click();
    await page.locator('#applications-menu [data-view='+key+']').click();
    if(await page.locator('#utility[open]').count())await page.keyboard.press('Escape');
  }
  const size=page.locator('#admin-page-size');await size.selectOption('50');
  assert.match(await page.locator('.management-applications thead').innerText(),/Verze 1.x[\s\S]*Verze 2.x/);
  const app=page.locator('.management-applications tr').filter({hasText:'Ukázkové PC'});
  assert.match(await app.innerText(),/1\.1\.1[\s\S]*2\.0\.8/);
  await app.locator('[data-action=admin-delete]').click();
  await page.locator('#utility [data-action=confirm-utility]').click();
  await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Aktivní instanci'));
  assert.equal(await app.count(),1);
  await page.locator('[data-action=logout]').first().click();
  await page.locator('#login-form [name=nick]').fill('demo-pokladník');
  await page.locator('#login-form button[type=submit]').click();
  await page.locator('[data-action=open-venue][data-venue=demo-small]').first().waitFor();
  assert.equal(await page.locator('[data-action=open-venue][data-venue=demo-large]').count(),0);
}

async function damagedStateChecks(page,base) {
  const raw = '{"version":1,"queue":[{"description":"neodeslaný test"}';
  const stored = () => page.evaluate(key => localStorage.getItem(key), storageKey);
  const saveRaw = value => page.evaluate(({key,value}) => localStorage.setItem(key,value), {key:storageKey,value});
  const warning = page.locator('#storage-warning');
  const reset = page.locator('[data-action=reset]');
  const confirm = page.locator('#utility [data-action=confirm-utility]');

  await page.goto(base);
  await saveRaw(raw);
  await page.reload();
  await warning.waitFor();
  assert.match(await warning.innerText(), /Zápis je zablokován/);
  const [backup] = await Promise.all([
    page.waitForEvent('download'),
    warning.locator('[data-action=download-damaged-state]').click(),
  ]);
  assert.equal(await fs.readFile(await backup.path(),'utf8'),raw);

  await openVenue(page,'demo-small');
  await page.locator('.venue-commands [data-action=new-settlement]').click();
  await page.locator('#editor button[type=submit]').click();
  await page.locator('#editor-error').waitFor();
  assert.match(await page.locator('#editor-error').innerText(),/původní data nebyla přepsána/);
  assert.equal(await stored(),raw);
  await page.locator('#editor [data-action=close-editor]').click();

  await reset.click();
  assert.match(await page.locator('#utility').innerText(),/nenačtená místní data/);
  await page.locator('#utility .dialog-actions [data-action=close-utility]').click();
  assert.equal(await stored(),raw);

  // A different damaged value arriving during confirmation must survive.
  await reset.click();
  await saveRaw('');
  await confirm.click();
  await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('mezitím změnila'));
  assert.equal(await stored(),'');

  // Empty data is also corruption. Only the explicit confirmed reset can replace it.
  await page.reload();
  await warning.waitFor();
  await reset.click();
  await confirm.click();
  await warning.waitFor({state:'hidden'});
  assert.equal((await state(page)).venues.length,24);
  assert.deepEqual((await state(page)).queue,[]);

  // Corruption discovered during saving, even without a storage event.
  await openVenue(page,'demo-small');
  await page.locator('.venue-commands [data-action=new-settlement]').click();
  await saveRaw(raw);
  await page.locator('#editor button[type=submit]').click();
  await page.locator('#editor-error').waitFor();
  assert.match(await page.locator('#editor-error').innerText(),/původní data nebyla přepsána/);
  assert.equal(await stored(),raw);
  assert.equal(await warning.isVisible(),true);
}

async function run(browser,base,label,checks,viewport={width:1440,height:980}){
  const context=await browser.newContext({viewport,acceptDownloads:true});
  const page=await context.newPage();page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
  try{await checks(page,base);assert.deepEqual(errors,[]);console.log('PASS',label);}
  finally{await context.close();}
}

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port+'/';
  try{
    for(const [name,engine] of Object.entries({chromium,firefox,webkit})){
      const browser=await engine.launch({headless:true});
      try{
        await run(browser,base,name+' detail, pagination and inputs',webChecks);
        await run(browser,base,name+' damaged storage and explicit recovery',damagedStateChecks);
        if(name==='chromium'){
          await run(browser,base,name+' 500 machines and exports',largeChecks);
          await run(browser,base,name+' Windows launcher and offline workflow',windowsChecks);
          await run(browser,base,name+' administration and access',administrationChecks);
          await run(browser,base,name+' narrow viewport',webChecks,{width:390,height:844});
        }
      }finally{await browser.close();}
    }
  }finally{await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
