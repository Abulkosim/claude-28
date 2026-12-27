import type { Role } from "../types";

/**
 * Column names people use, by role. English, Russian, Uzbek (both scripts),
 * Chinese, French, Spanish, German, Turkish. "|" separates names. The number
 * is how sure we are when a header is exactly that name.
 */
const NAMES: [Role, number, string][] = [
  ["time", 1, "picked at|pick time|picked time|pick date time|pick datetime|picking time|time picked|pick timestamp|timestamp|time stamp|datetime|date time|date and time|date heure|date et heure|fecha hora|fecha y hora|datum uhrzeit|tarih saat|scan time|scanned at|scan timestamp|confirmed at|confirm time|confirmation time|completed at|completion time|дата время|дата и время|дата время отбора|дата и время отбора|время отбора|время подбора|время сборки|время комплектации|время сканирования|sana vaqt|sana va vaqt|terish vaqti|yigish vaqti|сана вақт|сана ва вақт|拣货时间|拣选时间|拣货完成时间|日期时间|扫描时间|操作时间"],
  ["time", 0.97, "time|время|vaqt|vaqti|soat|вақт|вақти|соат|时间|heure|hora|zeit|uhrzeit|zeitpunkt|zeitstempel|saat|zaman|horodatage"],
  ["time", 0.85, "finished at|finish time|end time|event time|event date|transaction date|transaction time|время окончания|время завершения|время операции|完成时间|结束时间|date fin|heure fin|endzeit|bitis zamani"],
  ["time", 0.7, "started at|start time|время начала|开始时间|date debut|heure debut|startzeit|baslangic zamani"],
  ["time", 0.45, "created at|created|updated at|creation time|создан|дата создания|创建时间|下单时间"],
  ["date", 1, "date|pick date|picking date|дата|дата отбора|дата сборки|sana|sanasi|сана|санаси|日期|拣货日期|fecha|datum|tarih|jour|day"],
  ["picker", 1, "picker|picker name|picker id|picked by|user|user name|username|user id|operator|operator name|operator id|employee|employee name|employee id|worker|associate|staff|login|сотрудник|фио|фио сотрудника|пользователь|комплектовщик|сборщик|оператор|кладовщик|исполнитель|отборщик|работник|подборщик|xodim|ishchi|teruvchi|yiguvchi|terimchi|foydalanuvchi|omborchi|ходим|терувчи|йиғувчи|фойдаланувчи|омборчи|拣货员|拣货人|拣选员|操作员|操作人|员工|用户|作业员|作业人员|preparateur|preparatrice|operateur|utilisateur|employe|operario|preparador|usuario|empleado|operador|kommissionierer|mitarbeiter|benutzer|bediener|toplayici|personel|kullanici|calisan"],
  ["order", 1, "order|order no|order id|order number|order nr|order num|order code|sales order|so number|order ref|customer order|delivery|delivery no|заказ|заказа|номер заказа|заказ номер|заказ клиента|накладная|номер накладной|buyurtma|buyurtma raqami|buyurtma nomeri|буюртма|буюртма рақами|订单|订单号|订单编号|出库单|出库单号|单号|commande|n commande|no commande|numero commande|numero de commande|pedido|numero de pedido|n pedido|no pedido|num pedido|orden|auftrag|auftragsnummer|auftrag nr|auftrags nr|bestellung|bestellnummer|siparis|siparis no|siparis numarasi|invoice|invoice no"],
  ["tour", 1, "tour|tour id|tour no|batch|batch id|batch no|wave|wave id|wave no|cart|cart id|trolley|trip|trip id|task list|tasklist|pick list|picklist|pick list no|pick list id|pick run|route|route id|задание|номер задания|лист отбора|волна|номер волны|партия|тележка|маршрут|рейс|topshiriq|tolqin|partiya|arava|топшириқ|тўлқин|партия рақами|арава|波次|波次号|拣货单|拣货单号|任务号|任务单号|拣货任务|批次|批次号|拣货车|tournee|vague|chariot|lote|ola|oleada|carro|ruta|kommissionierauftrag|kommissionierliste|welle|wagen|tur|dalga|parti|toplama listesi|araba"],
  ["tour", 0.75, "task|task id|task no|任务"],
  ["loc", 1, "location|location code|location id|loc|loc code|loc id|bin|bin code|bin location|bin id|bin no|slot|slot id|slot code|address|storage bin|storage location|source bin|source location|from location|from loc|from bin|pick location|pick loc|pick bin|shelf|shelf location|position|cell|ячейка|ячейки|код ячейки|ячейка отбора|ячейка источник|из ячейки|адрес|адрес ячейки|адрес хранения|место|место хранения|складское место|локация|yacheyka|yacheyka kodi|manzil|joy|joylashuv|joyi|ячейкаси|манзил|жой|жойлашув|库位|库位号|库位编码|储位|储位号|货位|货位号|货位编码|拣货库位|emplacement|emplacement source|adresse|ubicacion|ubicacion origen|posicion|hueco|lagerplatz|lagerort|platz|stellplatz|fach|lokasyon|konum|raf|raf adresi|goz|adres"],
  ["loc", 0.4, "to location|to loc|to bin|dest location|destination location|target location|destination|ячейка назначения|в ячейку|目标库位|emplacement destination|ubicacion destino"],
  ["sku", 1, "sku|sku id|sku code|sku no|item|item no|item id|item code|item number|article|article no|article number|product|product id|product code|part|part no|part number|material|material number|товар|код товара|артикул|номенклатура|код номенклатуры|материал|mahsulot|mahsulot kodi|tovar|artikul|маҳсулот|маҳсулот коди|商品|商品编码|商品编号|商品代码|物料|物料编码|物料号|货品|货品编码|货号|reference|ref|reference article|code article|produit|articulo|producto|referencia|codigo articulo|codigo producto|artikel|artikelnummer|artikel nr|artikelnr|materialnummer|urun|urun kodu|stok kodu|malzeme|malzeme kodu"],
  ["sku", 0.6, "item name|product name|description|item description|ean|barcode|наименование|наименование товара|название|штрихкод|nomi|商品名称|品名|条码|designation|libelle|descripcion|bezeichnung|urun adi"],
  ["qty", 1, "qty|quantity|qty picked|picked qty|picked quantity|quantity picked|pick qty|pick quantity|units|pieces|pcs|order qty|ordered qty|order quantity|кол во|количество|колво|кол во шт|количество отобрано|отобрано|шт|кол|miqdor|miqdori|soni|dona|миқдор|миқдори|сони|数量|拣货数量|件数|实拣数量|quantite|qte|cantidad|cant|unidades|menge|anzahl|stuck|stueck|miktar|adet"],
];

const CJK = /[\u3400-\u9fff]/;

/** Lower case, no accents, no punctuation, single spaces. "Order_No." → "order no". */
export function normHeader(h: string): string {
  return h
    .replace(/(\p{Ll}|\d)(\p{Lu})/gu, "$1 $2")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\p{M}'’‘ʻʼ`]/gu, "")
    .replace(/ı/g, "i")
    .replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

interface Name {
  role: Role;
  weight: number;
  text: string;
  cjk: boolean;
}
const LIST: Name[] = NAMES.flatMap(([role, weight, names]) =>
  names.split("|").map((n) => {
    const text = normHeader(n);
    return { role, weight, text, cjk: CJK.test(text) };
  }),
);
const EXACT = new Map<string, Name[]>();
for (const n of LIST) EXACT.set(n.text, [...(EXACT.get(n.text) ?? []), n]);

export type HeaderMatch = Partial<Record<Role, number>>;

/** How well a header names each role, 0..1. Exact names score up to 0.98. */
export function matchHeader(header: string): HeaderMatch {
  const h = normHeader(header);
  const out: HeaderMatch = {};
  if (!h || h.length > 60) return out;
  const exact = EXACT.get(h);
  if (exact) {
    for (const n of exact) out[n.role] = Math.max(out[n.role] ?? 0, 0.98 * n.weight);
    return out;
  }
  const padded = ` ${h} `;
  for (const n of LIST) {
    let base = 0;
    if (n.cjk) {
      if (h.includes(n.text)) base = 0.6;
    } else if (padded.includes(` ${n.text} `)) base = 0.6;
    else if (n.text.length >= 4 && !h.includes(" ") && (h.startsWith(n.text) || h.endsWith(n.text)) && h !== "allocation") base = 0.5;
    if (!base) continue;
    const s = n.weight * (base + 0.35 * (n.text.length / h.length));
    if (s > (out[n.role] ?? 0)) out[n.role] = s;
  }
  return out;
}

/**
 * One piece of a location in a column of its own, from the widest to the
 * narrowest. "Rack" names the aisle in one building and the bay in the next,
 * so it only has a place in the order: after an aisle, before a bay.
 */
export type LocPart = "zone" | "aisle" | "row" | "rack" | "bay" | "level" | "slot";
export const PART_ORDER: LocPart[] = ["zone", "aisle", "row", "rack", "bay", "level", "slot"];
const PARTS: [LocPart, string][] = [
  ["zone", "zone|area|зона|zona|库区|zone de stockage|bereich|bolge|bolum|ҳудуд|hudud"],
  ["aisle", "aisle|lane|corridor|проход|аллея|коридор|yolak|yolakcha|йўлак|巷道|巷|通道|allee|couloir|pasillo|gang|gasse|koridor"],
  ["row", "row|line of racks|ряд|qator|қатор|排|rangee|fila|calle|reihe|sira"],
  ["rack", "rack|racking|стеллаж|stellaj|javon|стеллажи|жавон|货架|架|rayonnage|rack no|estanteria|estante|regal"],
  ["bay", "bay|section|column|col|module|stack|секция|колонна|столбец|модуль|пролет|seksiya|ustun|bolim|устун|бўлим|列|格|贝|travee|colonne|modulo|columna|seccion|feld|saule|spalte|sektion|modul|sutun|bolme"],
  ["level", "level|tier|height|shelf|beam|ярус|уровень|полка|этаж|высота|yarus|qavat|daraja|polka|қават|даража|层|层数|层级|niveau|etage|hauteur|nivel|altura|ebene|etage|hohe|fachboden|seviye|kat|raf"],
  ["slot", "slot|position|pos|place|bin|cell|side|место|ячейка|позиция|сторона|joy|orin|yacheyka|жой|ўрин|位|位置|货位|储位|库位|emplacement|posicion|hueco|platz|fach|lagerplatz|goz|pozisyon"],
];
const PART = new Map<string, LocPart>(PARTS.flatMap(([part, names]) => names.split("|").map((n): [string, LocPart] => [normHeader(n), part])));
const FILLER = /^(?:no|n|nr|num|numero|number|nummer|id|code|from|source|pick|loc|location|номер|код|raqami|рақами|kodi|коди|numarasi|kodu)$/;
const GENITIVE: Record<string, string> = { прохода: "проход", ряда: "ряд", стеллажа: "стеллаж", секции: "секция", яруса: "ярус", уровня: "уровень", места: "место", ячейки: "ячейка", полки: "полка", зоны: "зона" };

/** Which piece of a location a header names, if any: "Aisle No." and "Номер ряда" are, "To aisle" is not. */
export function locPart(header: string): LocPart | null {
  const h = normHeader(header);
  const words = h.split(" ").filter((w) => !FILLER.test(w));
  const bare = words.map((w) => GENITIVE[w] ?? w).join(" ");
  return PART.get(h) ?? PART.get(bare) ?? PART.get(bare.replace(/(?:编号|编码|号)$/, "")) ?? null;
}

/** How many different roles the cells of a row name. High for a header row. */
export function matchedRoles(cells: string[]): number {
  const seen = new Set<Role>();
  for (const c of cells) {
    if (c.length > 60) continue;
    const m = matchHeader(c);
    let best: Role | null = null;
    let score = 0.77;
    for (const r in m) {
      if (m[r as Role]! > score) {
        score = m[r as Role]!;
        best = r as Role;
      }
    }
    if (best) seen.add(best);
    else if (locPart(c)) seen.add("loc");
  }
  return seen.size;
}
