import { connection } from "next/server";
import PlazaClient from "./PlazaClient";

// Next 16 开启 cacheComponents 后不再允许 dynamic/revalidate 路由段配置，
// 用 connection() 显式声明该页面依赖请求、禁止静态化，同时配合 EdgeOne 缓存规则。
export const instant = false;

export default async function PlazaPage() {
  await connection();
  return <PlazaClient />;
}
