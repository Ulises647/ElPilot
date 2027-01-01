"""Optional local browser tests. See README.md. No personal documents needed."""
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from PIL import Image
from playwright.sync_api import expect, sync_playwright
from pptx import Presentation
from pptx.util import Inches
from reportlab.pdfgen.canvas import Canvas


def numbered_fixture(folder):
    doc = Document()
    numbering = doc.part.numbering_part.element
    def node(tag, **attrs):
        el = OxmlElement('w:' + tag)
        for k, v in attrs.items():
            el.set(qn('w:' + k), str(v))
        return el
    for abstract, fmt, start, ids in [(91, 'decimal', 4, [91, 92]), (93, 'bullet', 1, [93])]:
        base = node('abstractNum', abstractNumId=abstract)
        level = node('lvl', ilvl=0)
        level.append(node('start', val=start))
        level.append(node('numFmt', val=fmt))
        level.append(node('lvlText', val='%1.' if fmt == 'decimal' else '•'))
        base.append(level)
        numbering.append(base)
        for id in ids:
            num = node('num', numId=id)
            num.append(node('abstractNumId', val=abstract))
            if id == 92:
                override = node('lvlOverride', ilvl=0)
                override.append(node('startOverride', val=8))
                num.append(override)
            numbering.append(num)
    def line(text, id, level=0):
        p = doc.add_paragraph()
        prop = p._p.get_or_add_pPr()
        num = node('numPr')
        num.append(node('ilvl', val=level))
        num.append(node('numId', val=id))
        prop.append(num)
        p.add_run(text).bold = True
    line('First step', 91)
    line('Second step', 91)
    line('Third step', 91)
    doc.add_paragraph('Ordinary paragraph')
    line('Other sequence', 92)
    line('Bullet one', 93)
    line('Bullet two', 93)
    line('Unsupported level', 91, 1)
    doc.add_page_break()
    line('Continued step', 91)
    doc.save(str(folder / 'numbered.docx'))


def make_fixtures(folder):
    image = folder / 'image.png'
    Image.new('RGB', (160, 90), 'red').save(image)
    slides, text = Presentation(), Document()
    pdf = Canvas(str(folder / 'example.pdf'))
    for i in range(3):
        title = f'Page {i + 1}'
        slide = slides.slides.add_slide(slides.slide_layouts[1])
        slide.shapes.title.text = title
        slide.shapes.add_picture(str(image), Inches(3), Inches(2))
        pdf.drawString(120, 650, title)
        pdf.drawImage(str(image), 130, 280 + 50 * i)
        pdf.showPage()
        if i:
            text.add_page_break()
        text.add_heading(title, level=1)
        text.add_paragraph('中文, русский, çğıü')
        text.add_picture(str(image))
        text.add_table(rows=1, cols=2).cell(0, 1).text = 'Table'
    slides.save(str(folder / 'example.pptx'))
    text.save(str(folder / 'example.docx'))
    pdf.save()
    image_pdf = Canvas(str(folder / 'image-only.pdf'))
    image_pdf.drawImage(str(image), 130, 300)
    image_pdf.showPage()
    image_pdf.save()
    if shutil.which('soffice'):
        subprocess.run(
            ['soffice', '-env:UserInstallation=' + (folder / 'profile').as_uri(),
             '--headless', '--convert-to', 'doc', 'example.docx'],
            cwd=folder, check=True, timeout=80)
    (folder / 'example.html').write_text('''
       <style>body {background-image:url("https://invalid.invalid/background")}</style>
       <script>window.UNEXPECTED = true</script>
       <section><h1>Page 1</h1><img src="https://invalid.invalid/image"></section>
       <section><h1>Page 2</h1><iframe src="https://invalid.invalid/frame"></iframe>
         <table>
           <thead>
             <tr><th rowspan="2" scope="col" onclick="window.UNEXPECTED=true">Route</th>
                 <th colspan="2" scope="colgroup">Trips</th></tr>
             <tr><th scope="COL">Mon</th><th scope="col">Tue</th></tr>
           </thead>
           <tbody>
             <tr><th scope="row">East</th><td rowspan="2">12</td><td>8</td></tr>
             <tr><th scope="row">West</th><td>5</td></tr>
           </tbody>
         </table>
       </section>
       <section><h1>Page 3</h1><a href="javascript:void(0)">link</a>
         <table><tr>
           <th scope="rowgroup" rowspan="999" colspan="999">Group</th>
           <th scope="other" rowspan="0">Zero</th>
           <td scope="row" rowspan="-2">Negative</td><td rowspan="bad">Invalid</td>
         </tr></table>
       </section>
    ''', encoding='utf8')
    (folder / 'list-numbering.html').write_text('''
         <ol start="4" onclick="window.UNEXPECTED=true">
           <li>Connect the camera</li><li value="8">Start the demo</li><li>Advance a slide</li>
         </ol>
         <ol start="0"><li value="-2">Negative step</li><li>Next step</li></ol>
         <ol start="bad"><li value="8x">Invalid</li></ol>
         <ol><li>Normal</li></ol>
         <ul><li value="7">Bullet</li></ul>
    ''', encoding='utf8')
    (folder / 'long.htm').write_text('<p>Long paragraph</p>' * 250, encoding='utf8')
    (folder / 'bad.pptx').write_bytes(b'not a real archive')
    numbered_fixture(folder)


class LocalAssets(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Content-Security-Policy',
                         "default-src 'self'; worker-src 'self' blob:; "
                         "script-src 'self' 'wasm-unsafe-eval'; img-src 'self' blob: data:; "
                         "font-src 'self' blob: data:; style-src 'self' 'unsafe-inline'")
        super().end_headers()

    def log_message(self, *_):
        pass


@contextmanager
def serve(root=None):
    root = root or Path(__file__).resolve().parent
    handler = partial(LocalAssets, directory=str(root))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/'
        finally:
            server.shutdown()


def exercise(browser, folder, url):
    tab = browser.new_page(viewport={'width': 960, 'height': 650})
    external, errors = [], []

    def local_only(route):
        if route.request.url.startswith(url) and route.request.method == 'GET':
            route.continue_()
        else:
            external.append(route.request.url)
            route.abort()

    tab.route('**/*', local_only)
    tab.on('pageerror', lambda error: errors.append(str(error)))
    tab.goto(url)
    tab.evaluate("""async () => {
      const {openDocument} = await import('./index.mjs')
      document.body.replaceChildren()
      const mount = document.body.appendChild(document.createElement('div'))
      mount.style.cssText='width:900px;height:600px'
      const input = document.body.appendChild(document.createElement('input'))
      input.type='file'
      window.preview = async () => {
        window.reader?.destroy()
        window.reader = await openDocument(input.files[0], mount)
      }
      window.root = () => mount.firstChild?.shadowRoot
    }""")
    for sample in sorted(folder.glob('example.*')):
        tab.locator('input').set_input_files(sample)
        tab.evaluate('preview()')
        if sample.suffix == '.doc':
            assert '中文' in tab.evaluate("root().querySelector('main').textContent")
        else:
            assert tab.evaluate('reader.total') == 3, sample
            if sample.suffix == '.pdf':
                expect(tab.locator('.pdf-text pre')).to_contain_text('Page 1')
            tab.evaluate('reader.next()')
            assert tab.evaluate('reader.page') == 2
        if sample.suffix == '.pdf':
            expect(tab.locator('.pdf-text pre')).to_contain_text('Page 2')
            tab.locator('.pdf-text summary').focus()
            tab.keyboard.press('Enter')
            assert tab.locator('.pdf-text').get_attribute('open') is not None
            assert 'Page 1' not in tab.locator('.pdf-text pre').inner_text()
            assert 'Page 2' in tab.locator('.pdf-text').aria_snapshot()
        if sample.suffix in ('.pptx', '.pdf'):
            tab.evaluate("""async () => {
              const until = performance.now()+6000
              const drawn = () => {
                const c = root().querySelector('canvas')
                if (!c) return false
                const pixels = c.getContext('2d').getImageData(0,0,c.width,c.height).data
                for (let i=0; i<pixels.length; i+=4)
                  if(pixels[i]>230 && pixels[i+1]<10 && pixels[i+2]<10) return true
                return false
              }
              while (!drawn()) {
                if (performance.now() > until) throw Error('Missing red image in rendered page')
                await new Promise(requestAnimationFrame)
              }
            }""")
        elif sample.suffix == '.docx':
            assert tab.evaluate("root().querySelectorAll('table').length") == 3
        elif sample.suffix == '.html':
            assert not tab.evaluate("""window.UNEXPECTED ||
                !!root().querySelector('script,iframe,img,a,[onclick],td[scope]')""")
            cells = tab.evaluate("""Array.from(root().querySelectorAll('th,td'), cell =>
                [cell.textContent, cell.rowSpan, cell.colSpan, cell.getAttribute('scope')])""")
            assert cells == [
                ['Route', 2, 1, 'col'], ['Trips', 1, 2, 'colgroup'],
                ['Mon', 1, 1, 'col'], ['Tue', 1, 1, 'col'],
                ['East', 1, 1, 'row'], ['12', 2, 1, None], ['8', 1, 1, None],
                ['West', 1, 1, 'row'], ['5', 1, 1, None],
                ['Group', 20, 20, 'rowgroup'], ['Zero', 1, 1, None],
                ['Negative', 1, 1, None], ['Invalid', 1, 1, None],
            ], cells
        tab.evaluate('reader.zoom(1)')
        assert tab.evaluate('reader.zoomLevel') == 110
        if sample.suffix == '.pdf':
            expect(tab.locator('.pdf-text pre')).to_contain_text('Page 2')
            assert tab.locator('.pdf-text').count() == 1
        tab.evaluate('reader.resetZoom()')
        assert tab.evaluate('reader.zoomLevel') == 100
        tab.evaluate('reader.end()')
        assert tab.evaluate('reader.page === reader.total')
        tab.evaluate('reader.previous()')
        tab.evaluate('reader.home()')
        assert tab.evaluate('reader.page') == 1
        print('PASS', sample.suffix)
    tab.locator('input').set_input_files(folder / 'list-numbering.html')
    tab.evaluate('preview()')
    assert not tab.evaluate("window.UNEXPECTED || !!root().querySelector('[onclick]')")
    lists = tab.evaluate("""Array.from(root().querySelectorAll('ol,ul'), list =>
        [list.localName, list.getAttribute('start'),
         Array.from(list.children, item => item.getAttribute('value'))])""")
    assert lists == [
        ['ol', '4', [None, '8', None]], ['ol', '0', ['-2', None]],
        ['ol', None, [None]], ['ol', None, [None]], ['ul', None, [None]],
    ], lists
    tab.locator('input').set_input_files(folder / 'numbered.docx')
    tab.evaluate('preview()')
    assert tab.evaluate("Array.from(root().querySelectorAll('ol'), ol => ol.start)") == [4, 8, 7]
    assert tab.evaluate("Array.from(root().querySelectorAll('ol:first-of-type > li'), li => li.textContent)")[:3] == ['First step', 'Second step', 'Third step']
    assert tab.evaluate("Array.from(root().querySelectorAll('ul li'), li => li.textContent)") == ['Bullet one', 'Bullet two']
    assert tab.evaluate("root().querySelector('ol li span').style.fontWeight") == 'bold'
    assert tab.evaluate("Array.from(root().querySelectorAll('article > p'), p => p.textContent)").count('Ordinary paragraph') == 1
    assert 'Unsupported level' in tab.evaluate("root().querySelector('main').textContent")
    assert tab.evaluate("root().querySelectorAll('article').length") == 2
    print('PASS explicit numbering and list fallback')
    tab.locator('input').set_input_files(folder / 'image-only.pdf')
    tab.evaluate('preview()')
    expect(tab.locator('.pdf-text pre')).to_contain_text('No extractable text')
    assert tab.locator('canvas').count() == 1
    tab.locator('input').set_input_files(folder / 'long.htm')
    tab.evaluate('preview()')
    assert tab.evaluate('reader.total > 3')
    tab.evaluate('reader.next()')
    assert tab.evaluate("root().querySelector('.scroll').scrollTop > 0")
    tab.evaluate('reader.destroy()')
    assert tab.evaluate('!root()')
    tab.locator('input').set_input_files(folder / 'bad.pptx')
    assert tab.evaluate("preview().catch(e=>e.message)") == 'invalidDocument'
    assert not errors, errors
    assert not external, external
    print('PASS scrolling, cleanup, invalid input and request isolation')


def expect_names(tab, pages, scale):
    """The names hold the action and the value on the button, and nothing older."""
    expect(tab.locator('#pages')).to_have_accessible_name(pages)
    expect(tab.locator('#scale')).to_have_accessible_name(scale)


def page_jump(browser, folder, url):
    tab = browser.new_page(viewport={'width': 960, 'height': 650})
    tab.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
    tab.goto(url)
    expect(tab.locator('#pages')).to_have_text('1 / 3')
    expect_names(tab, 'Go to page, 1 / 3', 'Reset zoom, 100%')
    for suffix in ['pdf', 'pptx', 'docx']:
        tab.locator('#file').set_input_files(folder / ('example.' + suffix))
        expect(tab.locator('#close')).to_be_visible(timeout=15000)
        expect(tab.locator('#filename')).to_have_text('example.' + suffix)
        expect(tab.locator('#busy')).to_be_hidden(timeout=15000)
        expect(tab.locator('#pages')).to_be_enabled()
        if suffix == 'pdf':
            expect_names(tab, 'Go to page, 1 / 3', 'Reset zoom, 100%')
            tab.locator('[data-action="next"]').click()
            tab.locator('[data-action="zoomIn"]').click()
            expect_names(tab, 'Go to page, 2 / 3', 'Reset zoom, 110%')
            tab.locator('#language').select_option('tr')
            expect_names(tab, 'Sayfaya git, 2 / 3', 'Yakınlaştırmayı sıfırla, 110%')
            tab.locator('#scale').click()
            tab.locator('[data-action="previous"]').click()
            expect_names(tab, 'Sayfaya git, 1 / 3', 'Yakınlaştırmayı sıfırla, 100%')
            expect(tab.locator('.pdf-text summary')).to_have_text('Sayfa metni')
            expect(tab.locator('.pdf-text pre')).to_contain_text('Page 1')
            tab.locator('#language').select_option('en')
            expect(tab.locator('.pdf-text summary')).to_have_text('Page text')
        for number in [3, 2, 1]:
            tab.locator('#pages').click()
            tab.locator('#jumpInput').fill(str(number))
            tab.locator('#jumpInput').press('Enter')
            expect(tab.locator('#pages')).to_have_text(re.compile(rf'^{number} / '))
            assert tab.locator('#pages').evaluate('(el)=>el===document.activeElement')
        tab.locator('#pages').click()
        for bad in ['', '1.5', '1000']:
            tab.locator('#jumpInput').fill(bad)
            tab.locator('#jumpInput').press('Enter')
            assert tab.locator('#jumpError').is_visible()
        tab.locator('#jumpInput').press('Escape')
        assert tab.locator('#pages').inner_text().startswith('1 / ')
        tab.locator('[data-action="next"]').click()
        expect(tab.locator('#pages')).to_have_text(re.compile(r'^2 / '))
        tab.locator('#pages').click()
        tab.locator('#jumpInput').fill('3')
        tab.locator('#close').click()
        assert not tab.locator('#jumpForm').is_visible()
        assert tab.locator('#jumpInput').input_value() == ''
        print('PASS workspace page entry', suffix)
    tab.close()


def workspace_races(browser, url):
    tab = browser.new_page(viewport={'width': 960, 'height': 650})
    errors, external = [], []
    tab.on('pageerror', lambda error: errors.append(str(error)))

    def local_only(route):
        if route.request.url.startswith(url) and route.request.method == 'GET':
            route.continue_()
        else:
            external.append(route.request.url)
            route.abort()

    tab.route('**/*', local_only)
    tab.add_init_script("""(() => {
      const original = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function() {
        const bytes = await original.call(this);
        if (this.name !== 'slow.html') return bytes;
        return new Promise((resolve, reject) => {
          window.releaseRead = fail => {
            delete window.releaseRead;
            delete document.body.dataset.pendingRead;
            if (fail) reject(new Error('synthetic failed read'));
            else resolve(bytes);
          };
          document.body.dataset.pendingRead = 'true';
        });
      };
    })()""")

    def select(name, heading, count):
        html = ''.join(f'<section><h1>{heading} {i+1}</h1></section>' for i in range(count))
        tab.locator('#file').set_input_files({
            'name': name, 'mimeType': 'text/html', 'buffer': html.encode()
        })

    def begin():
        select('slow.html', 'Slow A', 3)
        expect(tab.locator('body')).to_have_attribute('data-pending-read', 'true')
        expect(tab.locator('#busy')).to_be_visible()

    def release(fail=False):
        # Let all continuations and layout notifications run after the gated
        # promise settles; no guessed delay controls the ordering.
        tab.evaluate("""async fail => {
          window.releaseRead(fail);
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
        }""", fail)

    def confirm_b():
        expect(tab.locator('#filename')).to_have_text('new.html')
        expect(tab.locator('#pages')).to_have_text('1 / 2')
        expect(tab.locator('#mount h1').first).to_have_text('New B 1')
        expect(tab.locator('#busy')).to_be_hidden()
        expect(tab.locator('#alert')).to_be_hidden()
        expect(tab.locator('#mount h1').last).to_have_text('New B 2')

    try:
        tab.goto(url)
        expect(tab.locator('#pages')).to_have_text('1 / 3')
        for fail in (False, True):
            begin()
            select('new.html', 'New B', 2)
            confirm_b()
            release(fail)
            confirm_b()
            tab.locator('[data-action=next]').click()
            expect(tab.locator('#pages')).to_have_text('2 / 2')
        begin()
        tab.locator('#close').click()
        release()
        expect(tab.locator('#demo')).to_be_visible()
        expect(tab.locator('#filename')).to_have_text('Practice deck')
        expect(tab.locator('#pages')).to_have_text('1 / 3')
        expect(tab.locator('#busy')).to_be_hidden()
        expect(tab.locator('#alert')).to_be_hidden()
        expect(tab.locator('#mount')).to_be_empty()
        assert not errors, errors
        assert not external, external
        print('PASS workspace superseded reads, failed read, close during load')
    finally:
        tab.close()


if __name__ == '__main__':
    with TemporaryDirectory() as files, serve() as origin, sync_playwright() as p:
        directory = Path(files)
        make_fixtures(directory)
        chromium = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        try:
            exercise(chromium, directory, origin)
            with serve(Path(__file__).resolve().parent.parent) as workspace:
                page_jump(chromium, directory, workspace)
                workspace_races(chromium, workspace)
        finally:
            chromium.close()
