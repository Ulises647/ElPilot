"""Mounted locale check; uses only a generated HTML document."""
import os
from playwright.sync_api import expect, sync_playwright
from camera_smoke import serve


def expect_close(tab, text):
    """The Close button uses the language of the guide, not of the workspace."""
    expect(tab.locator('#guideClose')).to_have_attribute('title', text)
    expect(tab.locator('#guideClose')).to_have_accessible_name(text)


def exercise(browser, origin):
    tab = browser.new_page()
    errors = []
    tab.on('pageerror', lambda error: errors.append(str(error)))
    try:
        tab.goto(origin)
        expect(tab.locator('#pages')).to_have_text('1 / 3')
        document = {
            'name': 'locale.html', 'mimeType': 'text/html',
            'buffer': b'<section><h1>Fixture</h1></section>'
        }
        tab.locator('#file').set_input_files(document)
        expect(tab.locator('#filename')).to_have_text('locale.html')
        expect(tab.locator('#mount h1')).to_have_text('Fixture')
        expect(tab.locator('#stage')).to_be_focused()
        tab.locator('#close').press('Enter')
        expect(tab.locator('#pages')).to_have_text('1 / 3')
        expect(tab.locator('#close')).to_be_hidden()
        expect(tab.locator('#open')).to_be_focused()
        tab.locator('#file').set_input_files(document)
        expect(tab.locator('#stage')).to_be_focused()
        tab.locator('#language').select_option('tr')
        expect(tab.locator('html')).to_have_attribute('lang', 'tr')
        expect(tab).to_have_title('Handestro · Belgeler')
        expect(tab.locator('#filename')).to_have_text('locale.html')
        expect(tab.locator('#mount h1')).to_have_text('Fixture')
        expect(tab.locator('#open')).to_have_text('Dosya aç')
        expect(tab.locator('[data-action=next]')).to_have_attribute('aria-label', 'İleri')
        expect(tab.locator('#tool-point')).to_contain_text('İşaret parmağınla göster')
        tab.locator('#gestureBook').click()
        expect(tab.locator('#gestureDialog')).to_have_attribute('lang', 'tr')
        expect(tab.locator('#guideLanguage')).to_be_hidden()
        expect_close(tab, 'Kapat')
        tab.locator('#guideClose').click()
        tab.locator('#file').set_input_files({
            'name': 'empty.pdf', 'mimeType': 'application/pdf', 'buffer': b''
        })
        expect(tab.locator('#alert')).to_be_visible()
        expect(tab.locator('#alert span')).to_have_text('Bu dosya okunamadı. Şifresiz bir PDF dene.')
        tab.reload()
        expect(tab.locator('#language')).to_have_value('tr')
        expect(tab.locator('#heading')).to_have_text('Eller serbest sunum yap')
        tab.locator('#language').select_option('en')
        tab.locator('#gestureBook').click()
        expect(tab.locator('#guideLanguage')).to_be_visible()
        expect_close(tab, 'Close')
        tab.locator('#guideLanguage').click()
        expect(tab.locator('#gestureDialog')).to_have_attribute('lang', 'tr')
        expect_close(tab, 'Kapat')
        tab.locator('#guideLanguage').click()
        expect(tab.locator('#gestureDialog')).to_have_attribute('lang', 'en')
        expect_close(tab, 'Close')
        # Closed in Turkish, the guide opens in the workspace language again.
        tab.locator('#guideLanguage').click()
        tab.locator('#guideClose').click()
        expect(tab.locator('#language')).to_have_value('en')
        tab.locator('#gestureBook').click()
        expect(tab.locator('#gestureDialog')).to_have_attribute('lang', 'en')
        expect_close(tab, 'Close')
        assert not errors, errors
        print('PASS Turkish document, guide, empty file and persisted locale')
    finally:
        tab.close()


if __name__ == '__main__':
    with serve() as origin, sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        try:
            exercise(browser, origin)
        finally:
            browser.close()
