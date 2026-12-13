#!/usr/bin/env python3
"""
Generate static, crawlable HTML snapshots for 4YOO public SEO routes.
Run from the website repository after downloading this file into ~/4YOO/website:
    python3 seo_prerender.py
This only creates/updates product/, shop/, and category/ route folders.
It does not modify app.js, index.html, CSS, backend APIs, cart, checkout, or login.
"""
from __future__ import annotations

import html
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import quote, unquote, urlparse
import xml.etree.ElementTree as ET

import requests

SITE = "https://fouryoo-customer-website.onrender.com"
API = "https://fouryoo.onrender.com/api/seo"
ROOT = Path(__file__).resolve().parent
INDEX = ROOT / "index.html"
TIMEOUT = 35
HEADERS = {"User-Agent": "4YOO-SEO-Prerender/1.0"}

def get_json(url):
    r = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
    r.raise_for_status()
    return r.json()

def esc(value):
    return html.escape(str(value or ""), quote=True)

def money(value):
    return f"₹{float(value or 0):,.2f}"

def image_url(value):
    if not value:
        return ""
    value = str(value)
    return value if value.startswith(("https://", "http://")) else "https://fouryoo.onrender.com/" + value.lstrip("/")

def set_meta(doc, selector_pattern, replacement):
    pattern = re.compile(selector_pattern, re.I | re.S)
    if pattern.search(doc):
        return pattern.sub(replacement, doc, count=1)
    return doc

def snapshot(title, description, canonical, content, image="", jsonld=None):
    doc = INDEX.read_text(encoding="utf-8")
    # Ensure assets resolve from the website root on nested routes.
    if not re.search(r"<base\b", doc, re.I):
        doc = re.sub(r"(<head\b[^>]*>)", lambda m: m.group(1) + '\n  <base href="/">', doc, count=1, flags=re.I)

    doc = set_meta(doc, r"<title>.*?</title>", f"<title>{esc(title)}</title>")
    doc = set_meta(doc, r'<meta\s+name=["\']description["\'][^>]*>', f'<meta name="description" content="{esc(description)}">')
    doc = set_meta(doc, r'<link\s+rel=["\']canonical["\'][^>]*>', f'<link rel="canonical" href="{esc(canonical)}">')
    doc = set_meta(doc, r'<meta\s+property=["\']og:title["\'][^>]*>', f'<meta property="og:title" content="{esc(title)}">')
    doc = set_meta(doc, r'<meta\s+property=["\']og:description["\'][^>]*>', f'<meta property="og:description" content="{esc(description)}">')
    doc = set_meta(doc, r'<meta\s+property=["\']og:url["\'][^>]*>', f'<meta property="og:url" content="{esc(canonical)}">')
    if image:
        doc = set_meta(doc, r'<meta\s+property=["\']og:image["\'][^>]*>', f'<meta property="og:image" content="{esc(image)}">')

    if jsonld:
        block = '<script type="application/ld+json">' + json.dumps(jsonld, ensure_ascii=False).replace("</", "<\\/") + '</script>'
        doc = re.sub(r'<script\s+type=["\']application/ld\+json["\'][^>]*>.*?</script>', block, doc, count=1, flags=re.I | re.S)

    main_html = f'<main id="seoPrerenderContent" style="max-width:1100px;margin:35px auto;padding:20px;min-height:65vh"><p><a href="/">4YOO Home</a></p>{content}</main>'
    # Replace only the customer-store main; keep header, dialogs, footer, and JS.
    doc, count = re.subn(r"<main\b[^>]*>.*?</main>", main_html, doc, count=1, flags=re.I | re.S)
    if count != 1:
        raise RuntimeError("Could not safely locate the main content in index.html")
    return doc

def write_route(kind, slug, doc):
    folder = ROOT / kind / slug
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "index.html").write_text(doc, encoding="utf-8")
    return folder / "index.html"

def main():
    if not INDEX.exists():
        raise SystemExit(f"index.html not found in {ROOT}; place this script inside ~/4YOO/website.")
    session = requests.Session()
    session.headers.update(HEADERS)

    sitemap_url = f"{API}/sitemap.xml"
    response = session.get(sitemap_url, timeout=TIMEOUT)
    response.raise_for_status()
    root = ET.fromstring(response.content)
    urls = [el.text.strip() for el in root.findall(".//{*}loc") if el.text]
    products = [u for u in urls if "/product/" in u]
    shops = [u for u in urls if "/shop/" in u]
    categories = [u for u in urls if "/category/" in u]

    created = []
    errors = []

    for url in products:
        product_id = url.rstrip("/").split("/")[-1]
        try:
            p = get_json(f"{API}/products/{quote(product_id)}")
            name = p.get("name") or f"Product {product_id}"
            category = p.get("category") or "General"
            shop_name = p.get("shop_name") or "4YOO"
            price = float(p.get("selling_price") or 0)
            discount = float(p.get("discount_percent") or 0)
            final_price = price * (1 - discount / 100)
            img = image_url(p.get("image_url"))
            desc = (p.get("description") or f"Buy {name} on 4YOO.").strip()
            meta = f"Buy {name} on 4YOO. {desc[:110]} Shop online from {shop_name}."
            canonical = f"{SITE}/product/{product_id}/"
            content = (
                f"<h1>{esc(name)}</h1>"
                + (f'<img src="{esc(img)}" alt="{esc(name)}" style="max-width:360px;width:100%;height:300px;object-fit:contain">' if img else "")
                + f"<p>{esc(desc)}</p><p>Category: {esc(category)}</p>"
                + f"<p><strong>{money(final_price)}</strong></p>"
                + (f"<p><del>{money(price)}</del> · {discount:g}% off</p>" if discount > 0 else "")
                + f"<p>{'In stock' if int(p.get('stock_quantity') or 0) > 0 else 'Currently out of stock'}</p>"
                + f'<p>Shop: <a href="/shop/{int(p.get("shop_id") or 0)}">{esc(shop_name)}</a></p>'
            )
            jsonld = {
                "@context": "https://schema.org", "@type": "Product",
                "name": name, "description": desc, "url": canonical,
                "image": [img] if img else [],
                "offers": {"@type": "Offer", "priceCurrency": "INR",
                           "price": f"{final_price:.2f}", "availability":
                           "https://schema.org/InStock" if int(p.get("stock_quantity") or 0) > 0 else "https://schema.org/OutOfStock",
                           "url": canonical}
            }
            created.append(write_route("product", product_id, snapshot(f"{name} | Buy Online on 4YOO", meta, canonical, content, img, jsonld)))
        except Exception as e:
            errors.append(f"product {product_id}: {e}")

    for url in shops:
        shop_id = url.rstrip("/").split("/")[-1]
        try:
            data = get_json(f"{API}/shops/{quote(shop_id)}")
            s = data.get("shop") or {}
            name = s.get("shop_name") or f"Shop {shop_id}"
            city = s.get("city") or ""
            canonical = f"{SITE}/shop/{shop_id}/"
            products_html = []
            for p in data.get("products") or []:
                pid = int(p.get("id") or 0)
                products_html.append(
                    f'<article><h3><a href="/product/{pid}">{esc(p.get("name"))}</a></h3>'
                    f'<p>{esc(p.get("description"))}</p><p>{money(p.get("selling_price"))}</p></article>'
                )
            rating = data.get("rating") or {}
            reviews = data.get("reviews") or []
            photo = image_url(s.get("profile_photo_url"))
            phone = s.get("phone") or ""
            address = s.get("address") or ""
            pin = s.get("pincode") or ""
            lat, lon = s.get("latitude"), s.get("longitude")
            maps = f"https://www.google.com/maps/dir/?api=1&destination={lat},{lon}" if lat is not None and lon is not None else ""

            product_cards = []
            for p in data.get("products") or []:
                pid = int(p.get("id") or 0)
                img = image_url(p.get("image_url"))
                card = '<article class="shop-profile-product">'
                if img:
                    card += f'<a href="/product/{pid}/"><img src="{esc(img)}" alt="{esc(p.get("name"))}" loading="lazy"></a>'
                card += f'<h3><a href="/product/{pid}/">{esc(p.get("name"))}</a></h3>'
                if p.get("description"):
                    card += f'<p>{esc(p.get("description"))}</p>'
                card += f'<strong>{money(p.get("selling_price"))}</strong></article>'
                product_cards.append(card)

            review_cards = []
            for r in reviews:
                stars = "★" * max(0, min(5, int(r.get("rating") or 0)))
                review_cards.append(
                    f'<article class="shop-review"><div class="shop-review-stars">{stars}</div>'
                    f'<p>{esc(r.get("review"))}</p></article>'
                )

            content = (
                '<section class="shop-profile-page">'
                '<p class="shop-breadcrumb"><a href="/">4YOO Home</a> › Shop Profile</p>'
                '<header class="shop-profile-hero">'
                + (f'<div class="shop-profile-avatar"><img src="{esc(photo)}" alt="{esc(name)} profile photo"></div>' if photo else '<div class="shop-profile-avatar"><span>🏪</span></div>')
                + '<div class="shop-profile-heading"><span class="shop-profile-label">4YOO VERIFIED SHOP</span>'
                + f'<h1>{esc(name)}</h1><p class="shop-profile-city">{esc(city or "Local shop")}</p>'
                + f'<div class="shop-profile-rating">★ {float(rating.get("average_rating") or 0):.1f} <span>({int(rating.get("total_ratings") or 0)} ratings)</span></div>'
                + '</div></header><div class="shop-profile-layout">'
                + '<aside class="shop-profile-details"><h2>Shop information</h2>'
                + (f'<p><b>Address</b><br>{esc(address)}</p>' if address else '')
                + (f'<p><b>City</b><br>{esc(city)}</p>' if city else '')
                + (f'<p><b>PIN Code</b><br>{esc(pin)}</p>' if pin else '')
                + (f'<p><b>Contact</b><br><a href="tel:{esc(phone)}">{esc(phone)}</a></p>' if phone else '')
                + (f'<a class="shop-map-button" href="{esc(maps)}" target="_blank" rel="noopener">Get directions ↗</a>' if maps else '')
                + '</aside><section class="shop-profile-products">'
                + f'<div class="shop-section-heading"><h2>Products from this shop</h2><span>{len(product_cards)} listed</span></div>'
                + '<div class="shop-profile-product-grid">'
                + ("".join(product_cards) if product_cards else '<p class="shop-profile-empty">No products currently listed.</p>')
                + '</div></section></div><section class="shop-profile-reviews"><h2>Customer reviews</h2>'
                + ("".join(review_cards) if review_cards else '<p class="shop-profile-empty">No written reviews yet.</p>')
                + '</section></section>'
            )
            jsonld = {"@context":"https://schema.org","@type":"LocalBusiness","name":name,"url":canonical}
            if city:
                jsonld["address"] = {"@type":"PostalAddress","addressLocality":city,"addressCountry":"IN"}
            created.append(write_route("shop", shop_id, snapshot(f"{name} | Shop on 4YOO", f"Explore products from {name} {city} on 4YOO.", canonical, content, jsonld=jsonld)))
        except Exception as e:
            errors.append(f"shop {shop_id}: {e}")

    for url in categories:
        slug = url.rstrip("/").split("/")[-1]
        category = unquote(slug)
        canonical = f"{SITE}/category/{quote(category, safe='')}/"
        # Category route API returns the category's public product list.
        try:
            data = get_json(f"{API}/categories/{quote(category, safe='')}")
            plist = data.get("products", []) if isinstance(data, dict) else []
        except Exception:
            plist = []
        items = []
        for p in plist:
            pid = int(p.get("id") or 0)
            items.append(f'<article><h2><a href="/product/{pid}">{esc(p.get("name"))}</a></h2><p>{esc(p.get("description"))}</p><p>{money(p.get("selling_price"))}</p></article>')
        content = f"<h1>{esc(category)} Products</h1><p>Discover {esc(category)} products from approved shops on 4YOO.</p>" + ("".join(items) if items else "<p>Explore this category on the 4YOO marketplace.</p>")
        jsonld = {"@context":"https://schema.org","@type":"CollectionPage","name":f"{category} Products","url":canonical}
        created.append(write_route("category", slug, snapshot(f"{category} Products | 4YOO", f"Browse {category} products from local shops on 4YOO.", canonical, content, jsonld=jsonld)))

    print(f"Sitemap URLs: {len(urls)} | Products: {len(products)} | Shops: {len(shops)} | Categories: {len(categories)}")
    print(f"Generated HTML pages: {len(created)}")
    print(f"Output folders: {ROOT}/product, {ROOT}/shop, {ROOT}/category")
    if errors:
        print("\nErrors:")
        for err in errors:
            print(" -", err)
        print("\nSome pages may be missing; resolve API errors before deploying.")
        sys.exit(2)
    print("DONE. Review generated files before committing/deploying.")

if __name__ == "__main__":
    main()
