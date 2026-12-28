import type { Role } from "../types";

/**
 * Column names people use, by role. English, Russian, Uzbek (both scripts),
 * Chinese, French, Spanish, German, Turkish, then Polish, Italian, Portuguese,
 * Dutch, Ukrainian, Kazakh and Japanese. "|" separates names. The number
 * is how sure we are when a header is exactly that name.
 */
const NAMES: [Role, number, string][] = [
  ["time", 1, "picked at|pick time|picked time|pick date time|pick datetime|picking time|time picked|pick timestamp|timestamp|time stamp|datetime|date time|date and time|date heure|date et heure|fecha hora|fecha y hora|datum uhrzeit|tarih saat|scan time|scanned at|scan timestamp|confirmed at|confirm time|confirmation time|completed at|completion time|дата время|дата и время|дата время отбора|дата и время отбора|время отбора|время подбора|время сборки|время комплектации|время сканирования|sana vaqt|sana va vaqt|terish vaqti|yigish vaqti|сана вақт|сана ва вақт|拣货时间|拣选时间|拣货完成时间|日期时间|扫描时间|操作时间"],
  ["time", 0.97, "time|время|vaqt|vaqti|soat|вақт|вақти|соат|时间|heure|hora|zeit|uhrzeit|zeitpunkt|zeitstempel|saat|zaman|horodatage"],
  ["time", 0.85, "finished at|finish time|end time|event time|event date|transaction date|transaction time|время окончания|время завершения|время операции|完成时间|结束时间|date fin|heure fin|endzeit|bitis zamani"],
  ["time", 0.7, "started at|start time|время начала|开始时间|date debut|heure debut|startzeit|baslangic zamani"],
  ["time", 0.45, "created at|created|updated at|creation time|создан|дата создания|创建时间|下单时间"],
  ["date", 1, "date|pick date|picking date|дата|дата отбора|дата сборки|sana|sanasi|сана|санаси|日期|拣货日期|fecha|datum|tarih|jour|day"],
  ["picker", 1, "picker|picker name|picker id|picked by|operator|operator name|operator id|employee name|employee id|worker|associate|сотрудник|фио|фио сотрудника|комплектовщик|сборщик|оператор|кладовщик|исполнитель|отборщик|работник|подборщик|xodim|ishchi|teruvchi|yiguvchi|terimchi|omborchi|ходим|терувчи|йиғувчи|омборчи|拣货员|拣货人|拣选员|操作员|操作人|员工|作业员|作业人员|preparateur|preparatrice|operateur|employe|operario|preparador|empleado|operador|kommissionierer|mitarbeiter|bediener|toplayici|personel|calisan"],
  ["order", 1, "order|order no|order id|order number|order nr|order num|order code|sales order|so number|order ref|customer order|delivery|delivery no|заказ|заказа|номер заказа|заказ номер|заказ клиента|накладная|номер накладной|buyurtma|buyurtma raqami|buyurtma nomeri|буюртма|буюртма рақами|订单|订单号|订单编号|出库单|出库单号|单号|commande|n commande|no commande|numero commande|numero de commande|pedido|numero de pedido|n pedido|no pedido|num pedido|orden|auftrag|auftragsnummer|auftrag nr|auftrags nr|bestellung|bestellnummer|siparis|siparis no|siparis numarasi|invoice|invoice no"],
  ["tour", 1, "tour|tour id|tour no|batch|batch id|batch no|wave|wave id|wave no|cart|cart id|trolley|trip|trip id|task list|tasklist|pick list|picklist|pick list no|pick list id|pick run|route|route id|задание|номер задания|лист отбора|волна|номер волны|партия|тележка|маршрут|рейс|topshiriq|tolqin|partiya|arava|топшириқ|тўлқин|партия рақами|арава|波次|波次号|拣货单|拣货单号|任务号|任务单号|拣货任务|批次|批次号|拣货车|tournee|vague|chariot|lote|ola|oleada|carro|ruta|kommissionierauftrag|kommissionierliste|welle|wagen|rolli|rollwagen|kommissionierwagen|rollcontainer|carrito|carretilla|carro id|n carro|no carro|tur|dalga|parti|toplama listesi|araba|araba no|sepet|sepet no|toplama arabasi|roll cage|rollcage|pick cart|picking cart|cart code|trolley id|trolley no|truck roll|chariot no|no chariot|n chariot|roll|carrito id|n carrito|no carrito|lista de picking|lista de surtido|hoja de picking|bon de preparation|liste de preparation|picklist id|picklist no|номер тележки|тележка номер|код тележки|тележки|номер листа|лист подбора|лист сборки|сборочный лист|маршрутный лист отбора|terish varaqasi|arava raqami|aravacha|savat|аравача|арава рақами|сават|小车|小车号|拣货车号|拣货小车|推车|拣货单编号|拣选单|拣选单号|kommissionierliste nr|picklisten nr|pickliste|wagennummer|wagen nr"],
  ["tour", 0.8, "tote|tote id|tote no|tote number|tote code|picking tote|basket|basket id|container|container id|container no|crate|bac|bacs|caisse|cubeta|cesta|contenedor|behalter|behalternummer|kiste|box id|тара|номер тары|код тары|контейнер|номер контейнера|короб|корзина|ящик|konteyner|quti|yashik|идиш|идиш рақами|контейнер рақами|周转箱|周转箱号|容器|容器号|料箱|箱号|kasa|koli|kosz|pojemnik|contenitore|cesto|krat|コンテナ|オリコン"],
  ["tour", 0.75, "task|task id|task no|任务"],
  ["loc", 1, "location|location code|location id|loc|loc code|loc id|bin|bin code|bin location|bin id|bin no|slot|slot id|slot code|address|storage bin|storage location|откуда|из места|source bin|source location|from location|from loc|from bin|pick location|pick loc|pick bin|shelf|shelf location|position|cell|ячейка|ячейки|код ячейки|ячейка отбора|ячейка источник|из ячейки|адрес|адрес ячейки|адрес хранения|место|место хранения|складское место|локация|yacheyka|yacheyka kodi|manzil|joy|joylashuv|joyi|ячейкаси|манзил|жой|жойлашув|库位|库位号|库位编码|储位|储位号|货位|货位号|货位编码|拣货库位|emplacement|emplacement source|adresse|ubicacion|ubicacion origen|posicion|hueco|lagerplatz|lagerort|platz|stellplatz|fach|lokasyon|konum|raf|raf adresi|goz|adres"],
  ["loc", 0.4, "to location|to loc|to bin|dest location|destination location|target location|destination|ячейка назначения|в ячейку|куда|目标库位|emplacement destination|ubicacion destino"],
  ["sku", 1, "sku|sku id|sku code|sku no|item|item no|item id|item code|item number|article|article no|article number|product|product id|product code|part|part no|part number|material|material number|товар|код товара|артикул|номенклатура|код номенклатуры|материал|mahsulot|mahsulot kodi|tovar|artikul|маҳсулот|маҳсулот коди|商品|商品编码|商品编号|商品代码|物料|物料编码|物料号|货品|货品编码|货号|reference|ref|reference article|code article|produit|articulo|producto|referencia|codigo articulo|codigo producto|artikel|artikelnummer|artikel nr|artikelnr|materialnummer|urun|urun kodu|stok kodu|malzeme|malzeme kodu"],
  ["sku", 0.6, "item name|product name|description|item description|ean|barcode|наименование|наименование товара|название|штрихкод|nomi|商品名称|品名|条码|designation|libelle|descripcion|bezeichnung|urun adi"],
  ["qty", 1, "qty|quantity|qty picked|picked qty|picked quantity|quantity picked|pick qty|pick quantity|units|pieces|pcs|кол во|количество|колво|кол во шт|количество отобрано|отобрано|шт|кол|miqdor|miqdori|soni|dona|миқдор|миқдори|сони|数量|拣货数量|件数|实拣数量|quantite|qte|cantidad|cant|unidades|menge|anzahl|stuck|stueck|miktar|adet"],
  // More languages, and systems that shorten everything.
  ["time", 1, "conf date time|confirmation date time|picked|date picked|pick date|pick end|picked on|confirmed on|confirmed|completed on|completed|scan date|data pobrania|czas pobrania|data i czas|data i godzina|data kompletacji|data e ora prelievo|data e ora|data ora|data prelievo|ora prelievo|data hora|data e hora|data hora separacao|tijdstip|picktijd|datum tijd|час відбору|дата відбору|дата та час|іріктеу уақыты|жинау уақыты|уақыты|日時|作業日時|ピッキング日時|出庫日時|ピッキング時間|trndte|trandate|pckdte|cmpdte|lstdte|adddte|dt|dttm|ts|tstamp|date heure prelevement|fecha hora picking|toplama zamani|toplama tarihi"],
  ["time", 0.97, "godzina|czas|ora|orario|tijd|час|уақыт|時刻|時間|tm"],
  ["date", 1, "data|datum|дата відбору|күні|күн|日付|conf date|confirmation date|shift date|дата смены|smena sanasi"],
  ["picker", 1, "picked by|confirmed by|completed by|picker user|pick user|scanned by|pracownik|operator wms|kompletujacy|magazynier|pakowacz|operatore|addetto|magazziniere|prelevatore|separador|operador de separacao|colaborador|funcionario|medewerker|orderpicker|працівник|комірник|збирач|оператор|қызметкер|жинаушы|пайдаланушы|қоймашы|作業者|担当者|ピッカー|ユーザー|usrid|user cd|empl|emp|emp id|oper|opr|pckr|modified by user"],
  ["order", 1, "zamowienie|nr zamowienia|numer zamowienia|zlecenie|nr zlecenia|ordine|numero ordine|n ordine|ordine n|numero do pedido|bestelling|bestelnummer|ordernummer|ordernr|замовлення|номер замовлення|тапсырыс|тапсырыс нөмірі|тапсырыс номірі|注文番号|受注番号|オーダー番号|出荷番号|ord|ord no|ord id|ordno|ordnum|ordnbr|sales ord|transfer order|to number|delivery note|orderkey|shipment|shipment id|document no|doc no"],
  ["tour", 0.95, "cart no|cart number|cart code|tote cart|pick run id|trasa|wozek|nr wozka|wozek nr|numer wozka|lista kompletacyjna|carrello n|numero carrello|lista di prelievo|carrinho n|numero carrinho|lista de separacao|pickkar|karnummer|picklijst|візок номер|номер візка|арба нөмірі|カート|カート番号|fala|carrello|missione|onda|carrinho|kar|хвиля|візок|маршрутный лист|арба|толқын|ウェーブ|バッチ|台車|wavkey|wave nbr|batch nbr|trip number|tour number|tour nr"],
  ["loc", 1, "lokalizacja|lokacja|adres lokalizacji|miejsce|polozenie|ubicazione|posizione|locazione|endereco|localizacao|endereco origem|posicao|locatie|locatiecode|opslaglocatie|комірка|місце|місце зберігання|адреса|ұяшық|ұяшык|орын|мекенжай|ロケーション|棚番|棚番号|保管場所|source stor bin|source storage bin|stor bin|srcloc|src loc|frmloc|from loc id|locn|locn brcd|loc nbr|stoloc|source|from|bin loc"],
  ["loc", 0.4, "dstloc|dest|to|destination bin|dest loc|toloc|target bin|shipping lane|staging lane|docelowa|destinazione"],
  ["sku", 1, "towar|indeks|kod towaru|produkt|articolo|codice articolo|prodotto|produto|codigo do produto|item code|artikelcode|товар|артикул|код товару|тауар|тауар коды|商品コード|品番|品目|商品番号|itm|itm cd|itemnbr|prtnum|prdno|matnr|mat no|item nbr|itemkey"],
  ["qty", 1, "actual qty|act qty|confirmed qty|pick qty actual|ilosc|ilosc pobrana|sztuk|szt|quantita|qta|quantita prelevata|pezzi|quantidade|qtd|qtde|aantal|hoeveelheid|кількість|к сть|саны|мөлшері|数|個数|ピッキング数|trnqty|qtypicked|untqty|pckqty|conf qty"],
  ["qty", 0.75, "order qty|ordered qty|ordered quantity|requested qty|order quantity|qty ordered|qty requested|заказано|план|计划数量|订单数量"],
  // "User" may be whoever typed the order in. "Picked by" can't be.
  ["picker", 0.93, "user|user name|username|user id|login|staff|employee|пользователь|usuario|utilisateur|benutzer|kullanici|foydalanuvchi|фойдаланувчи|用户|uzytkownik|utente|gebruiker|користувач|usr|usr id"],
];

// Made before the pick, or by someone who never walked.
const EARLY =
  /(?:^| )(?:creat\p{L}*|creation|releas\p{L}*|ordered|order date|order time|entered|entry|import\p{L}*|plann?ed|due|ship\p{L}*|deliver\p{L}*|expiry|expir\p{L}*|birth|utworzen\p{L}*|creazione|criacao|erstell\p{L}*|angelegt|besteldatum|auftragsdatum|создан\p{L}*|создал|дата заказа|дата документа|plan|план\p{L}*|buyurtma sanasi|下单\p{L}*|创建\p{L}*|订单日期)(?: |$)|^date commande$|创建|下单/u;
/** True for "Created at", "Release time", "Order date", "Created by user": real columns, but not about the pick. */
export const isEarly = (header: string): boolean => EARLY.test(normHeader(header));

const OTHER =
  /(?:^| )(?:status|state|type|kind|uom|unit|client|customer|cust|owner|company|warehouse|site|whse|carrier|supplier|vendor|lot|serial|weight|volume|duration|sec|seconds|min|minutes|priority|lp|lpn|pallet|tote|container|channel|country|city|reason|note|notes|comment|remarks|descr?iption|line|line no|seq|zone|dock|door|статус|тип|вид|ед|клиент|покупатель|склад|поставщик|перевозчик|вес|объем|примечание|комментарий|зона|единица|holati|turi|mijoz|ombor|stan|typ|klient|magazyn|stato|tipo|cliente|magazzino|estado|almacen|statut|client|entrepot|durum|musteri|depo|kunde|lager|einheit|cliente|status picking|smena|shift|смена)(?: |$)|状态|类型|客户|仓库|单位|备注|状態|種別|倉庫/u;
/** True when the name plainly says something no role covers, such as "Status" or "Customer". */
export const isOther = (header: string): boolean => OTHER.test(normHeader(header));

/** True for the far end of a move: "To Loc", "Dest". That is a place, and not where the pick was. */
export const isDestination = (header: string): boolean => /^(?:to|dest|destination|target|dst|docelowa|destino|ziel|nach|vers|куда|hedef)(?: (?:loc|location|bin|slot|zone|area|address|aisle|id|code|место|ячейка|ячейку))*$|^(?:to|dst)loc$|目标/u.test(normHeader(header));
/** True for a place, at either end of a move: never an item, an order or a person. */
export const isPlace = (header: string): boolean => isDestination(header) || /^(?:from|source|src|frm|origin|откуда|von|kaynak)(?: (?:loc|location|bin|slot|zone|area|address|id|code|место|ячейка))*$|^(?:src|frm)loc$/u.test(normHeader(header));

const KINDS =
  /(?:^| )(?:status|state|type|operation|operation type|movement|movement type|transaction|transaction type|trans type|trntyp|task type|activity|action|result|статус|тип|операция|тип операции|вид операции|движение|состояние|holati|amal|amal turi|turi|stan|operacja|stato|operazione|estado|operacion|movimiento|statut|mouvement|durum|islem|hareket|vorgang|bewegungsart)(?: |$)|状态|操作类型|类型|状態|作業種別/u;
/** True when the column says how far a line has got, and not what was done with it. */
export const isStatus = (header: string): boolean => /(?:^| )(?:status|state|result|статус|состояние|holati|stan|stato|estado|statut|durum)(?: |$)|状态|状態/u.test(normHeader(header));

/** True for a column that says what kind of row it is: picks, put-aways, cancelled lines. */
export const isRowKind = (header: string): boolean => KINDS.test(normHeader(header)) && !/(?:^| )(?:order|pick type|picking type|customer|client|заказа|клиента|unit|location|bin)(?: |$)/u.test(normHeader(header));

const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;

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
  // "Created at" is a time and "Order date" a date, but the pick happened later.
  const early = EARLY.test(h);
  if (exact) {
    for (const n of exact) out[n.role] = Math.max(out[n.role] ?? 0, 0.98 * n.weight);
    if (early) for (const role of ["time", "date", "picker"] as const) if (out[role]) out[role] = Math.min(out[role]!, 0.42);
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
  if (early) for (const role of ["time", "date", "picker"] as const) if (out[role]) out[role] = Math.min(out[role]!, 0.42);
  // Durations and line numbers borrow the words of a time and an order.
  if (/(?:^| )(?:sec|secs|seconds|min|mins|minutes|duration|сек|мин)(?: |$)/.test(h)) delete out.time;
  if (/(?:^| )(?:line|line no|type|status|date|name|lines)$/.test(h) && out.order) out.order *= 0.6;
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
