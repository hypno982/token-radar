"""Render the radar's four screenshots from the dashboard's own page, at the gate's size.

The page must hold its frame: the board shot is 1440x900 (long 1440, short 900 >= 800) and every
screenshot lands between 120 KB and 500 KB so three fit under the dossier's image cap.
"""
import asyncio, json, sys, os
from playwright.async_api import async_playwright

ROOT = "/root/.agent/makefun/radar2"
OUT = os.path.join(ROOT, "out", "dashboard")
SHOTS = os.path.join(ROOT, "screenshots")
W, H = 1440, 900


async def main():
    os.makedirs(SHOTS, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--force-device-scale-factor=1", "--hide-scrollbars"])
        page = await b.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto("file://" + os.path.join(OUT, "index.html"), wait_until="load")
        await page.wait_for_timeout(500)

        n = await page.evaluate("document.querySelectorAll('#rows tr').length")
        print("rows rendered:", n)
        if errors:
            print("PAGE ERRORS:", errors)

        # 1. the board: the controls and a full screen of ranked rows, which is what the radar is for
        await page.evaluate("document.getElementById('board').scrollIntoView({block:'start'})")
        await page.wait_for_timeout(250)
        await page.screenshot(path=os.path.join(SHOTS, "1-board.png"), type="png")
        board_rows = await page.evaluate("document.querySelectorAll('#rows tr').length")

        # 2. a protocol's detail view, the drawer open on rank 1
        slug = await page.evaluate("window.RADAR.rows[0].slug")
        opened = await page.evaluate(f"window.RADAR_PAGE.detail({json.dumps(slug)})")
        await page.wait_for_timeout(400)
        await page.screenshot(path=os.path.join(SHOTS, "2-detail.png"), type="png")

        # 3. a filtered view: the search box holds a term, the chips narrow the lane
        await page.keyboard.press("Escape")
        await page.wait_for_timeout(200)
        await page.evaluate("window.RADAR_PAGE.screenshot('filtered')")
        await page.fill("#q", "lend")
        await page.wait_for_timeout(300)
        filtered_n = await page.evaluate("document.querySelectorAll('#rows tr').length")
        await page.screenshot(path=os.path.join(SHOTS, "3-filtered.png"), type="png")

        # 4. the method: the KPI strip, the fitted formula, both held-out test tables and the ledger
        await page.fill("#q", "")
        await page.evaluate("""() => { const t = [...document.querySelectorAll('#tabs .tab')].find(b => b.textContent.startsWith('Ranked')); t.click(); }""")
        await page.evaluate("document.getElementById('model').scrollIntoView({block:'start'}); window.scrollBy(0,-120)")
        await page.wait_for_timeout(300)
        wl_n = await page.evaluate("document.querySelectorAll('#rows tr').length")
        await page.screenshot(path=os.path.join(SHOTS, "4-method.png"), type="png")

        print("detail opened:", opened, "| filtered rows:", filtered_n, "| rows after reset:", wl_n)
        await b.close()

asyncio.run(main())
