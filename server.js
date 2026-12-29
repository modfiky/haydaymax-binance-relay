// HayDayMax Binance relay v5 — Render (Frankfurt) free web service
// Same logic as Cloudflare Worker version, plain Node http, no dependencies.
// Secrets via Render Environment: BINANCE_API_KEY, BINANCE_API_SECRET,
// RELAY_SHARED_SECRET. Never in code/chat/git.
import http from "node:http";
import crypto from "node:crypto";

const clean = (v) => String(v ?? "").trim();
const env = process.env;

function authorized(req) {
  const expected = clean(env.RELAY_SHARED_SECRET);
  const given = clean(req.headers["x-relay-secret"]);
  if (!expected || expected.length < 32 || !given) return false;
  const a = crypto.createHash("sha256").update(expected).digest();
  const b = crypto.createHash("sha256").update(given).digest();
  return crypto.timingSafeEqual(a, b);
}

function parsePayHistoryBody(ok, status, body) {
  const code = String(body?.code ?? body?.errorCode ?? "");
  const message = String(body?.message ?? body?.msg ?? "");
  const restricted = status === 451 || /restricted location/i.test(message);
  if (ok && body && (body.success === true || ((code === "0" || code === "000000") && !restricted))) {
    return Array.isArray(body.data) ? body.data : [];
  }
  throw new Error(`binance_error:${code || status}:${message.slice(0, 160)}`);
}

async function binancePayHistory(startMs, endMs) {
  const params = new URLSearchParams({
    startTimestamp: String(Math.max(0, Math.floor(startMs))),
    endTimestamp: String(Math.floor(endMs)),
    limit: "100",
    recvWindow: "10000",
    timestamp: String(Date.now()),
  });
  const qs = params.toString();
  const signature = crypto.createHmac("sha256", clean(env.BINANCE_API_SECRET)).update(qs).digest("hex");
  const res = await fetch(`https://api.binance.com/sapi/v1/pay/transactions?${qs}&signature=${signature}`, {
    headers: { "X-MBX-APIKEY": clean(env.BINANCE_API_KEY) },
  });
  const body = await res.json().catch(() => null);
  return parsePayHistoryBody(res.ok, res.status, body);
}

const txIdOf = (tx) => String(tx?.transactionId ?? tx?.orderId ?? tx?.id ?? "").trim();
const txTimeOf = (tx) => {
  const t = Number(tx?.transactionTime ?? tx?.time ?? 0);
  return Number.isFinite(t) ? t : 0;
};

function usdtAmountOf(tx) {
  const cur = String(tx?.currency ?? "").toUpperCase();
  const amt = Number(tx?.amount);
  if (cur === "USDT" && Number.isFinite(amt)) return amt;
  if (Array.isArray(tx?.fundsDetail)) {
    let sum = 0, seen = false;
    for (const f of tx.fundsDetail) {
      if (String(f?.currency ?? "").toUpperCase() === "USDT") {
        const a = Number(f?.amount);
        if (Number.isFinite(a)) { sum += a; seen = true; }
      }
    }
    if (seen) return sum;
  }
  return null;
}

function noteCodeOf(v) { const raw = String(v ?? "").toUpperCase(); const m = raw.match(/HD[-\s]?([A-Z0-9]{8})/); return m ? "HD-" + m[1] : raw.trim(); }function matchTransaction(tx, req) {
  if (!tx || !txIdOf(tx)) return false;
  const note = noteCodeOf(tx.note);
  if (!note || note !== noteCodeOf(req.note_code)) return false;
  const amt = usdtAmountOf(tx);
  if (amt === null || amt <= 0) return false;
  if (Math.round(amt * 100) !== Math.round(Number(req.pay_amount) * 100)) return false;
  const t = txTimeOf(tx);
  const from = new Date(req.note_created_at).getTime() - 2 * 60 * 1000;
  const to = new Date(req.expires_at).getTime() + 10 * 60 * 1000;
  return !!t && t >= from && t <= to;
}

function senderOf(tx){const cands=[tx?.payerInfo?.name,tx?.payerName,tx?.counterparty?.name,tx?.senderName,tx?.fromName,tx?.payerInfo?.binanceId,tx?.payerId];for(const c of cands){const v=String(c??"").trim();if(v)return v.slice(0,80)}return ""} function seenInfo(data,pending){const seen=data.filter(item=>noteCodeOf(item?.note)===noteCodeOf(pending.note_code));if(!seen.length)return{detail:"no_transfer_with_note"};const ok=seen.some(item=>{const a=usdtAmountOf(item);return a!==null&&a>0&&Math.round(a*100)===Math.round(Number(pending.pay_amount)*100)});const first=seen[0];return{detail:ok?"note_and_amount_seen_time_outside_window":"note_seen_amount_mismatch",seen_amount:usdtAmountOf(first),seen_tx_id:txIdOf(first),seen_time_iso:txTimeOf(first)?new Date(txTimeOf(first)).toISOString():null,sender:senderOf(first)}} function errorParts(e) {
  const msg = e instanceof Error ? e.message : "";
  const rest = msg.startsWith("binance_error:") ? msg.slice(14) : "";
  const sep = rest.indexOf(":");
  return {
    error_code: sep >= 0 ? rest.slice(0, sep) : rest || "unknown",
    error_message: sep >= 0 ? rest.slice(sep + 1) : "",
  };
}

const region = clean(env.RENDER_REGION) || "frankfurt";

const server = http.createServer(async (req, res) => {
  const send = (body, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  if (req.method === "GET" && (req.url === "/health" || req.url === "/")) {
    return send({ status: "ok", region });
  }
  if (req.method === "GET" && req.url === "/probe") {
    const probe = async (url) => {
      try {
        const r = await fetch(url);
        const body = await r.text();
        return { status: r.status, body: body.slice(0, 200) };
      } catch (e) {
        return { status: 0, body: String(e?.message || e).slice(0, 200) };
      }
    };
    const [ping, time, pay] = await Promise.all([
      probe("https://api.binance.com/api/v3/ping"),
      probe("https://api.binance.com/api/v3/time"),
      probe("https://api.binance.com/sapi/v1/pay/transactions"),
    ]);
    const geoBlocked = [ping, time, pay].some(
      (p) => p.status === 451 || p.status === 403 || /restricted location/i.test(p.body),
    );
    return send({ region, geo_blocked: geoBlocked, ping, time, pay_unsigned: pay });
  }
  if (req.method !== "POST") return send({ status: "error", error: "method_not_allowed" }, 405);
  if (!authorized(req)) return send({ status: "error", error: "unauthorized" }, 401);

  let raw = "";
  for await (const chunk of req) raw += chunk;
  let payload = {};
  try { payload = JSON.parse(raw || "{}"); } catch { payload = {}; }

  const configured = !!(clean(env.BINANCE_API_KEY) && clean(env.BINANCE_API_SECRET));
  if (!configured) return send({ status: "not_configured", configured: false, colo: region, country: "DE" });

  try {
    if (payload.action === "test") {
      const now = Date.now();
      await binancePayHistory(now - 60 * 1000, now);
      return send({ status: "configured", configured: true, colo: region, country: "DE" });
    }
    if(payload.action==="scan_unnoted"){const mins=Math.min(60,Math.max(5,Number(payload.minutes)||20));const now=Date.now();const data=await binancePayHistory(now-mins*60000,now+60000);const items=data.filter(tx=>{const a=usdtAmountOf(tx);return txIdOf(tx)&&a!==null&&a>0&&!/^HD-[A-Z0-9]{8}$/.test(noteCodeOf(tx.note))}).slice(0,20).map(tx=>({tx_id:txIdOf(tx),amount:usdtAmountOf(tx),time_iso:txTimeOf(tx)?new Date(txTimeOf(tx)).toISOString():null,sender:senderOf(tx),note:String(tx.note??"").slice(0,60)}));return send({status:"ok",items,colo:region,country:"DE"})}     if (payload.action === "check_batch") { const list=Array.isArray(payload.pending)?payload.pending.slice(0,50):[]; if(!list.length) return send({status:"ok",results:[],colo:region,country:"DE"}); const from=Math.min(...list.map(x=>new Date(x.note_created_at).getTime()-120000)); const to=Math.max(...list.map(x=>new Date(x.expires_at).getTime()+600000)); if(!Number.isFinite(from)||!Number.isFinite(to)||to<from||to-from>86400000) return send({status:"error",error:"bad_window"},400); const data=await binancePayHistory(from,Math.min(to,Date.now()+60000)); const results=list.map(pending=>{const tx=data.find(item=>matchTransaction(item,pending)); if(tx) return {note_code:pending.note_code,status:"matched",tx:{id:txIdOf(tx),amount:usdtAmountOf(tx),currency:"USDT",time_iso:new Date(txTimeOf(tx)).toISOString()}}; return {note_code:pending.note_code,status:"waiting",...seenInfo(data,pending)};}); return send({status:"ok",results,tx_count:data.length,colo:region,country:"DE"}); } if (payload.action === "check") {
      const pending = payload.pending;
      if (!pending?.note_code || !pending?.pay_amount || !pending?.note_created_at || !pending?.expires_at) {
        return send({ status: "error", error: "pending_required" }, 400);
      }
      const from = new Date(pending.note_created_at).getTime() - 2 * 60 * 1000;
      const to = new Date(pending.expires_at).getTime() + 10 * 60 * 1000;
      if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || to - from > 24 * 60 * 60 * 1000) {
        return send({ status: "error", error: "bad_window" }, 400);
      }
      const data = await binancePayHistory(from, Math.min(to, Date.now() + 60 * 1000));
      const tx = data.find((item) => matchTransaction(item, pending));
      if (!tx) return send({status:"waiting",...seenInfo(data,pending),tx_count:data.length,colo:region,country:"DE"});
      return send({
        status: "matched",
        colo: region,
        country: "DE",
        tx: { id: txIdOf(tx), amount: usdtAmountOf(tx), currency: "USDT", time_iso: new Date(txTimeOf(tx)).toISOString() },
      });
    }
    return send({ status: "error", error: "bad_action" }, 400);
  } catch (e) {
    return send({ status: "error", configured: true, colo: region, country: "DE", ...errorParts(e) });
  }
});

server.listen(process.env.PORT || 10000);
