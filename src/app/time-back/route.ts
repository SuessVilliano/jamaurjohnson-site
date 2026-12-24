import { TIME_BACK_PAGE_HTML } from "./html";

export function GET() {
  return new Response(TIME_BACK_PAGE_HTML, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}
