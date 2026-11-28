from pathlib import Path
import os
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get("JARDIN_CHROMIUM"),timeout=20000)
    page=browser.new_page()
    page.set_default_timeout(15000)
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.goto((root/"guide.html").as_uri(),wait_until="domcontentloaded")
    page.bring_to_front()
    page.evaluate("document.fonts.ready")
    assert page.locator("article").count()==6
    for width in [1440,390]:
        page.set_viewport_size({"width":width,"height":900})
        page.goto((root/"catalog.html").as_uri())
        page.locator("#DeliveryLog").wait_for()
        assert page.locator(".fb-gallery-grid article").count()==120
        assert page.evaluate("document.documentElement.scrollWidth")<=width
        page.locator("#DeliveryLog tbody input").first.check()
        page.locator("#DeliveryLog summary").first.click()
        page.locator("#Dialog button").first.click()
        page.keyboard.press("Escape")
        booking=page.locator(".fb-example").filter(has=page.locator("summary",has_text="booking"))
        booking.locator("summary").first.click()
        booking.locator("input[type=date]").fill("2026-12-04")
        booking.locator("input[type=date]").press("ArrowUp")
        booking.get_by_label("10:30").check()
        booking.get_by_role("button",name="Confirm booking").click()
        assert booking.get_by_text("Booking confirmed",exact=True).is_visible()
        print(f"{width}px: catalog, delivery log, modal and booking passed",flush=True)
    assert not errors,errors
    browser.close()
