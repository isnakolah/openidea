import axios from "axios";
import { bus } from "./bus.js";
import { ORDERS } from "./paths.js";

const base = process.env.ORDERS_URL ?? "http://orders.example.org";
const menu = axios.create({ baseURL: "https://menu.example.org/v1" });

export const open = () => fetch(`${base}${ORDERS}?state=open`);
export const one = (id: string) => fetch(new URL(`/orders/${encodeURIComponent(id)}`, base));
export const cancel = (id: string) => fetch(base + "/orders/" + id, { method: "DELETE" });
export const any = (url: string, options: RequestInit) => fetch(url, options);
export const dish = (id: number) => menu.get<Dish>(`dishes/${id}`);

bus.subscribe("OrderPlaced", (order) => console.log(order));
bus.subscribe((everything) => console.log(everything));
