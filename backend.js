/* 缪斯电子后端接入层（无依赖，原生 fetch 调 Supabase REST）
   用法：页面先引 config.js，再引本文件。
   - MuseBackend.enabled()            是否已配置后端
   - MuseBackend.loadProducts()       从数据库拉全部上架产品（失败返回 null，前端用本地目录兜底）
   - MuseBackend.searchProducts(q,k)  数据库搜索（失败返回 null）
   - MuseBackend.submitInquiry(data)  询价存库，data={name,company,contact,note,items:[{pn,brand,cat,qty,unit}]}
   返回的产品字段已映射成现有页面 PRODUCTS 的形状：pn/kind/cat/brand/desc/specs/price/unit/stock/lead
*/
(function () {
  var cfg = window.MUSE_BACKEND || {};
  var base = (cfg.supabaseUrl || "").replace(/\/$/, "");
  var key = cfg.supabaseAnonKey || "";

  function enabled() { return !!(base && key); }
  function headers(extra) {
    var h = { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" };
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }
  function mapProduct(r) {
    return {
      pn: r.pn, kind: r.kind, cat: r.cat, brand: r.brand,
      desc: r.description, specs: Array.isArray(r.specs) ? r.specs : [],
      price: r.price, unit: r.unit, stock: r.stock, lead: r.lead
    };
  }
  async function loadProducts() {
    if (!enabled()) return null;
    try {
      var res = await fetch(base + "/rest/v1/products?select=*&is_active=eq.true&order=sort_order.asc,pn.asc&limit=500",
        { headers: headers() });
      if (!res.ok) return null;
      var rows = await res.json();
      return rows.length ? rows.map(mapProduct) : null;
    } catch (e) { return null; }
  }
  async function searchProducts(q, kind) {
    if (!enabled()) return null;
    try {
      var res = await fetch(base + "/rest/v1/rpc/search_products", {
        method: "POST", headers: headers(),
        body: JSON.stringify({ q: q || "", kind_filter: kind || "all" })
      });
      if (!res.ok) return null;
      return (await res.json()).map(mapProduct);
    } catch (e) { return null; }
  }
  async function submitInquiry(data) {
    if (!enabled()) return { ok: false, reason: "backend-not-configured" };
    try {
      // 先建询价单并拿回 id（RLS 允许访客 insert；return=representation 需要 select 权限，
      // 访客没有 select 权限时改用客户端生成 UUID，避免拿不到 id）
      var inquiryId = (crypto.randomUUID ? crypto.randomUUID() :
        "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
          var r = Math.random() * 16 | 0, v = c === "x" ? r : (r & 0x3 | 0x8);
          return v.toString(16);
        }));
      var res = await fetch(base + "/rest/v1/inquiries", {
        method: "POST", headers: headers({ Prefer: "return=minimal" }),
        body: JSON.stringify({
          id: inquiryId, name: data.name, company: data.company || "",
          contact: data.contact, note: data.note || "", source: "website"
        })
      });
      if (!res.ok) return { ok: false, reason: "inquiry-insert-" + res.status };
      var items = (data.items || []).map(function (it) {
        return {
          inquiry_id: inquiryId, pn: it.pn, brand: it.brand || "",
          cat: it.cat || "", qty: Math.max(1, parseInt(it.qty, 10) || 1000),
          unit: it.unit || "pcs"
        };
      });
      if (items.length) {
        var res2 = await fetch(base + "/rest/v1/inquiry_items", {
          method: "POST", headers: headers({ Prefer: "return=minimal" }),
          body: JSON.stringify(items)
        });
        if (!res2.ok) return { ok: false, reason: "items-insert-" + res2.status, inquiryId: inquiryId };
      }
      return { ok: true, inquiryId: inquiryId };
    } catch (e) { return { ok: false, reason: "network" }; }
  }
  window.MuseBackend = {
    enabled: enabled, loadProducts: loadProducts,
    searchProducts: searchProducts, submitInquiry: submitInquiry
  };
})();
