'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Download, ImagePlus, IndianRupee, Package, PackageX, Plus, Search, Upload, Wand2 } from 'lucide-react';
import { buttonStyle, cardStyle, exportCsv, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';
import { FormModal } from './form-modal';
import { PhotoPicker } from './photo-picker';
import { ShopOrders } from './shop-orders';
import { StockForm, StockLedger, MOVEMENT_LABELS } from './inventory-stock';
import { YttcKit } from './yttc-kit';
import { INVENTORY_HEADERS, parseInventoryCsv, type InventoryImportType } from '../lib/inventory-csv';

type Usage = 'SALE' | 'INTERNAL' | 'BOTH';
const USAGE: Record<Usage, string> = { SALE: 'For sale', INTERNAL: 'YTTC / studio use', BOTH: 'For sale + YTTC' };
type Item = { id: string; sku: string; name: string; category: string; priceMinor: number; reorderLevel: number; status: string; description: string | null; imageUrl: string | null; usage: Usage; keepForStudio: number; costMinor: number | null; unit: string; supplier: string | null; barcode: string | null; sold30Days: number; reserved: number; sellable: number; onHand: number; lowStock: boolean; lastMovementAt: string | null };
type Movement = { id: string; productId: string; kind: string; type: string; quantity: number; reason: string; unitCostMinor: number | null; createdAt: string };
type Category = { id: string; code: string; name: string; status: string; sortOrder: number; productCount: number };
type Detail = { product: Item; onHand: number; movements: Movement[]; movementCount: number };
type View = 'catalog' | 'orders' | 'kit' | 'stock' | 'categories';
const VIEWS: [View, string][] = [['catalog', 'Products'], ['orders', 'Orders & sales'], ['kit', 'YTTC kit'], ['stock', 'Stock ledger'], ['categories', 'Categories']];
type Form = 'product' | 'bulk' | 'category' | null;
type StockFilter = 'ALL' | 'IN' | 'LOW' | 'OUT';
type Sort = 'NEW' | 'NAME' | 'STOCK' | 'SOLD' | 'VALUE';
const PAGE = 25;
const rupees = (value: string, label: string) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || Math.abs(Math.round(n * 100) - n * 100) > 1e-6) throw new Error(`${label}: enter an amount with up to two decimal places`);
  return Math.round(n * 100);
};
const stockState = (item: Item): [string, string] => item.status !== 'ACTIVE' ? ['Inactive', 'bg-stone-100 text-stone-600'] : item.onHand <= 0 ? ['Out of stock', 'bg-rose-100 text-rose-800'] : item.lowStock ? ['Low stock', 'bg-amber-100 text-amber-900'] : ['In stock', 'bg-emerald-100 text-emerald-900'];
/** Enough to cover the last 30 days of sales on top of the alert level. */
const suggestedOrder = (item: Item) => item.status === 'ACTIVE' && item.lowStock ? Math.max(1, item.reorderLevel + Math.max(item.sold30Days, item.reorderLevel, 1) - item.onHand) : 0;
const money = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(minor / 100);
const date = (value: string) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Could not complete the action';

/** `canManage`: products, stock and kit. `canSell`: orders and counter sales. */
export function InventoryWorkspace({ token, tenant, canManage, canSell }: { token: string; tenant: string; canManage: boolean; canSell: boolean }) {
  const views = VIEWS.filter(([key]) => (key === 'orders' ? canSell : canManage));
  const [view, setView] = useState<View>(() => { const tab = new URLSearchParams(window.location.search).get('tab'); return (views.find(([key]) => key === tab) ?? views[0])?.[0] ?? 'catalog'; });
  const [form, setForm] = useState<Form>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [stocking, setStocking] = useState<{ item?: Item; action: string } | null>(null);
  const [ledgerKey, setLedgerKey] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [usageFilter, setUsageFilter] = useState<Usage | ''>('');
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'INACTIVE' | ''>('ACTIVE');
  const [sort, setSort] = useState<Sort>('NEW');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [product, setProduct] = useState({ id: '', name: '', category: '', price: '', reorderLevel: '5', status: 'ACTIVE', description: '', imageUrl: '', usage: 'SALE' as Usage, keepForStudio: '0', sku: '', cost: '', unit: 'pcs', supplier: '', barcode: '', openingStock: '0' });
  /** True once the person typed a SKU; the automatic one is then left alone. */
  const [ownSku, setOwnSku] = useState(false);
  const [picking, setPicking] = useState(false);
  const [resumeProduct, setResumeProduct] = useState(false);
  const [categoryDraft, setCategoryDraft] = useState({ id: '', name: '', status: 'ACTIVE', sortOrder: '100' });
  const [importType, setImportType] = useState<InventoryImportType>('PRODUCTS');
  const [importRows, setImportRows] = useState<Record<string, string | number>[]>([]);
  const [fileName, setFileName] = useState('');

  const load = useCallback(async () => {
    if (!canManage) return;
    setLoading(true);
    try {
      const [catalog, categoryMaster] = await Promise.all([
        instituteRequest<Item[]>('/institute/inventory/summary', token, tenant),
        instituteRequest<Category[]>('/institute/inventory/categories', token, tenant),
      ]);
      setItems(catalog); setCategories(categoryMaster);
      setError('');
    } catch (caught) { setError(errorText(caught)); }
    finally { setLoading(false); }
  }, [token, tenant, canManage]);
  useEffect(() => { void load(); }, [load]);

  async function showDetail(id: string) {
    setSelectedId(id); setDetail(null); setError('');
    try { setDetail(await instituteRequest<Detail>(`/institute/inventory/product/${id}`, token, tenant)); }
    catch (caught) { setError(errorText(caught)); }
  }
  function startProduct(item?: Item) {
    setProduct(item ? { id: item.id, name: item.name, category: item.category, price: String(item.priceMinor / 100), reorderLevel: String(item.reorderLevel), status: item.status, description: item.description ?? '', imageUrl: item.imageUrl ?? '', usage: item.usage, keepForStudio: String(item.keepForStudio), sku: item.sku, cost: item.costMinor === null ? '' : String(item.costMinor / 100), unit: item.unit, supplier: item.supplier ?? '', barcode: item.barcode ?? '', openingStock: '0' } : { id: '', name: '', category: categories.find(category => category.status === 'ACTIVE')?.code ?? '', price: '', reorderLevel: '5', status: 'ACTIVE', description: '', imageUrl: '', usage: 'SALE', keepForStudio: '0', sku: '', cost: '', unit: 'pcs', supplier: '', barcode: '', openingStock: '0' });
    setOwnSku(Boolean(item)); setForm('product'); setError('');
  }
  function startCategory(category?: Category) {
    setCategoryDraft(category ? { id: category.id, name: category.name, status: category.status, sortOrder: String(category.sortOrder) } : { id: '', name: '', status: 'ACTIVE', sortOrder: '100' });
    setForm('category'); setError(''); setResumeProduct(false);
  }
  function startStock(item?: Item, action = 'RECEIVE') { setStocking({ item, action }); setError(''); }
  async function generateSku() {
    if (!product.name.trim() || !product.category) { setError('Enter the product name and category first; the SKU is made from them.'); return; }
    try {
      const { sku } = await instituteRequest<{ sku: string }>(`/institute/inventory/sku?category=${encodeURIComponent(product.category)}&name=${encodeURIComponent(product.name)}`, token, tenant);
      setProduct((old) => ({ ...old, sku })); setOwnSku(false); setError('');
    } catch (caught) { setError(errorText(caught)); }
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!form || form === 'bulk') return;
    setBusy(true); setError(''); setMessage('');
    try {
      if (form === 'category') {
        const saved = await instituteRequest<Category>(`/institute/inventory/categories${categoryDraft.id ? `/${categoryDraft.id}` : ''}`, token, tenant, categoryDraft.id ? 'PATCH' : 'POST', { name: categoryDraft.name, status: categoryDraft.status, sortOrder: Number(categoryDraft.sortOrder) });
        if (resumeProduct) {
          // The first category was needed for a product: go back to that form with it selected.
          setCategories((old) => [...old, saved]); setProduct((old) => ({ ...old, category: saved.code })); setResumeProduct(false); setForm('product');
          return;
        }
        setMessage(categoryDraft.id ? 'Category updated.' : 'Category added to the master.');
      } else if (form === 'product') {
        const opening = product.id ? 0 : Number(product.openingStock || 0), costMinor = product.cost === '' ? null : rupees(product.cost, 'Cost price');
        const saved = await instituteRequest<{ id: string; sku: string }>(`/institute/products${product.id ? `/${product.id}` : ''}`, token, tenant, product.id ? 'PATCH' : 'POST', {
          name: product.name, category: product.category, priceMinor: rupees(product.price, 'Selling price'), reorderLevel: Number(product.reorderLevel), status: product.status, description: product.description || null, imageUrl: product.imageUrl || null,
          usage: product.usage, keepForStudio: product.usage === 'BOTH' ? Number(product.keepForStudio) : 0, costMinor, unit: product.unit, supplier: product.supplier || null, barcode: product.barcode || null,
          ...(product.sku.trim() ? { sku: product.sku } : {}), ...(product.id ? {} : { openingStock: opening }),
        });
        setMessage(product.id ? 'Product updated.' : `Product ${saved.sku} added${opening ? ` with ${opening} ${product.unit} in stock` : '. Receive stock to start selling it'}.`);
      }
      setForm(null); await load();
      if (selectedId) await showDetail(selectedId);
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  }
  async function chooseFile(file?: File) {
    setImportRows([]); setFileName(file?.name ?? ''); setError('');
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw new Error('CSV must be smaller than 1 MB');
      setImportRows(parseInventoryCsv(await file.text(), importType, categories.filter(category => category.status === 'ACTIVE').map(category => category.code)));
    } catch (caught) { setError(errorText(caught)); }
  }
  async function upload() {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await instituteRequest<{ imported: number }>('/institute/inventory/bulk', token, tenant, 'POST', { type: importType, rows: importRows });
      setMessage(`${result.imported} ${importType === 'PRODUCTS' ? 'products' : 'stock movements'} imported successfully.`);
      setForm(null); setImportRows([]); setFileName(''); await load();
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  }
  const categoryNames = new Map(categories.map(category => [category.code, category.name]));
  const active = items.filter(item => item.status === 'ACTIVE');
  const value = (item: Item) => Math.max(0, item.onHand) * (item.costMinor ?? 0);
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = items.filter(item => {
    const text = `${item.name} ${item.sku} ${item.barcode ?? ''} ${item.supplier ?? ''} ${categoryNames.get(item.category) ?? item.category}`.toLowerCase();
    return words.every(word => text.includes(word)) && (!categoryFilter || item.category === categoryFilter) && (!usageFilter || item.usage === usageFilter) && (!statusFilter || item.status === statusFilter)
      && (stockFilter === 'ALL' || (stockFilter === 'IN' ? item.onHand > 0 : stockFilter === 'LOW' ? item.lowStock : item.onHand <= 0));
  });
  if (sort !== 'NEW') filtered.sort((a, b) => sort === 'NAME' ? a.name.localeCompare(b.name) : sort === 'STOCK' ? a.onHand - b.onHand : sort === 'SOLD' ? b.sold30Days - a.sold30Days : value(b) - value(a));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE)), current = Math.min(page, pages), rows = filtered.slice((current - 1) * PAGE, current * PAGE);
  const filtering = Boolean(words.length || categoryFilter || usageFilter || statusFilter !== 'ACTIVE' || stockFilter !== 'ALL');
  const pick = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };
  const clearFilters = () => { setSearch(''); setCategoryFilter(''); setUsageFilter(''); setStatusFilter('ACTIVE'); setStockFilter('ALL'); setPage(1); };
  const showStock = (filter: StockFilter) => { clearFilters(); setStockFilter(filter); setView('catalog'); };
  const noCost = active.filter(item => item.costMinor === null && item.onHand > 0).length;
  const cards = [
    { label: 'Active products', value: String(active.length), note: `${active.reduce((n, i) => n + i.onHand, 0)} units on hand`, icon: Package, open: () => showStock('ALL') },
    { label: 'Stock value (cost)', value: money(active.reduce((n, i) => n + value(i), 0)), note: noCost ? `${noCost} without a cost price` : 'At average cost', icon: IndianRupee, open: () => { showStock('ALL'); setSort('VALUE'); } },
    { label: 'Low stock', value: String(active.filter(i => i.lowStock).length), note: 'At or below the alert level', icon: AlertTriangle, open: () => showStock('LOW') },
    { label: 'Out of stock', value: String(active.filter(i => i.onHand <= 0).length), note: 'Nothing left to sell or use', icon: PackageX, open: () => showStock('OUT') },
  ];
  const exportRows = (list: Item[]) => list.map(item => ({ ...item, category: categoryNames.get(item.category) ?? item.category, price: item.priceMinor / 100, cost: item.costMinor === null ? '' : item.costMinor / 100, stockValue: value(item) / 100, suggestedOrder: suggestedOrder(item) }));
  const reorder = active.filter(item => item.lowStock);
  const actions = (item: Item) => <><button className={secondaryStyle} onClick={() => startStock(item)}>Stock</button><button className={secondaryStyle} onClick={() => startProduct(item)}>Edit</button><button className={secondaryStyle} onClick={() => void showDetail(item.id)}>History</button></>;
  const photo = (item: Item) => item.imageUrl ? <img src={item.imageUrl} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover"/> : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-stone-100 text-stone-400 dark:bg-stone-800"><Package size={18} aria-hidden/></span>;
  const badge = (item: Item) => { const [label, style] = stockState(item); return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${style}`}>{label}</span>; };

  return <div className="space-y-5">
    <section className="rounded-2xl bg-gradient-to-br from-stone-950 via-emerald-950 to-emerald-800 p-5 text-white sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.2em] text-emerald-300">Studio store</p><h1 className="mt-2 text-2xl font-bold sm:text-3xl">Inventory &amp; Shop</h1><p className="mt-2 max-w-xl text-sm text-emerald-100">Products you sell and items you keep for YTTC, in one stock. Products for sale appear on your website and in the student shop.</p></div>{canManage && <button className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-emerald-950" onClick={() => { setForm('bulk'); setError(''); }}><Upload size={16}/> Bulk upload</button>}</div>
    </section>
    {canManage && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map(card => <button key={card.label} type="button" onClick={card.open} className={`${cardStyle} text-left transition hover:border-emerald-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600`}><span className="flex items-center gap-2 text-xs text-stone-500"><card.icon size={16} className="text-emerald-600" aria-hidden/>{card.label}</span><strong className="mt-2 block text-xl tabular-nums sm:text-2xl">{card.value}</strong><span className="text-xs text-stone-500">{card.note}</span></button>)}
    </div>}
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Inventory sections">{views.map(([key,label]) => <button key={key} role="tab" aria-selected={view===key} className={view===key ? buttonStyle : secondaryStyle} onClick={() => { setView(key); setPage(1); setForm(null); setDetail(null); }}>{label}</button>)}</div>
    {error && !form && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {message && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}

    {form === 'bulk' && <FormModal size="xl" title="Bulk upload" error={error} onClose={() => setForm(null)}><section><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm text-stone-500">Download a template, fill it, preview the rows, then import. The whole file is saved together. Product prices use INR. Use an active category code from Categories. SKU may stay empty; it is then generated. Stock uploads use an existing SKU and IN or OUT movement.</p><p className="mt-2 text-xs text-stone-500">Active codes: {categories.filter(category=>category.status==="ACTIVE").map(category=>`${category.code} (${category.name})`).join(", ")||"Create a category first"}</p></div></div><div className="mt-4 flex flex-wrap gap-2">{(['PRODUCTS','STOCK'] as const).map(type => <button key={type} className={importType===type?buttonStyle:secondaryStyle} onClick={() => { setImportType(type); setImportRows([]); setFileName(''); setError(''); }}>{type === 'PRODUCTS' ? 'New products + opening stock' : 'Stock receipts / issues'}</button>)}</div><div className="mt-4 flex flex-wrap items-center gap-3"><button className={secondaryStyle} onClick={() => exportCsv(`inventory-${importType.toLowerCase()}-template`, INVENTORY_HEADERS[importType], [])}><Download size={15} className="mr-2"/> Download CSV template</button><label className={secondaryStyle}>Choose CSV<input type="file" accept=".csv,text/csv" className="sr-only" onChange={event => void chooseFile(event.target.files?.[0])}/></label><span className="text-xs text-stone-500">{fileName || 'Max 500 rows · 1 MB'}</span></div>{importRows.length>0 && <><p className="mt-4 text-sm font-semibold">{importRows.length} rows ready · previewing first 5</p><div className="mt-2 overflow-x-auto"><table className="min-w-full text-left text-xs"><thead><tr>{Object.keys(importRows[0]!).map(key => <th key={key} className="border-b p-2">{key}</th>)}</tr></thead><tbody>{importRows.slice(0,5).map((row,index)=><tr key={index}>{Object.values(row).map((value,column)=><td key={column} className="border-b p-2">{String(value)}</td>)}</tr>)}</tbody></table></div><button className={`${buttonStyle} mt-4`} disabled={busy} onClick={() => void upload()}>{busy ? 'Importing…' : `Import ${importRows.length} rows`}</button></>}</section></FormModal>}

    {form && form !== 'bulk' && <FormModal title={form === 'category' ? categoryDraft.id ? 'Edit category' : 'Add category' : form === 'product' ? product.id ? 'Edit product' : 'Add product' : ''} error={error} onClose={() => { if (!picking) { setForm(null); setResumeProduct(false); } }}><form onSubmit={event => void save(event)}>
      {form === 'category' && <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm">Category name<input className={`${inputStyle} mt-1`} required minLength={2} maxLength={80} value={categoryDraft.name} onChange={event=>setCategoryDraft({...categoryDraft,name:event.target.value})}/></label><label className="text-sm">Display order<input className={`${inputStyle} mt-1`} type="number" min="0" max="10000" step="1" required value={categoryDraft.sortOrder} onChange={event=>setCategoryDraft({...categoryDraft,sortOrder:event.target.value})}/></label><label className="text-sm">Status<select className={`${inputStyle} mt-1`} value={categoryDraft.status} onChange={event=>setCategoryDraft({...categoryDraft,status:event.target.value})}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label><p className="self-end text-xs text-stone-500">Code is generated from the name and stays fixed when renamed. Inactive categories remain on existing products.</p></div>}      {form === 'product' && <div className="mt-4 grid gap-3 sm:grid-cols-2">{!categories.some(category => category.status === 'ACTIVE') && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2">Every product needs a category, and you have none yet. <button type="button" className="font-semibold underline" onClick={() => { startCategory(); setResumeProduct(true); }}>Add your first category</button></p>}<h4 className="border-b border-stone-200 pb-1 text-xs font-semibold uppercase tracking-wide text-stone-500 sm:col-span-2 dark:border-stone-800">Product</h4><label className="text-sm">Product name<input className={`${inputStyle} mt-1`} required maxLength={200} value={product.name} onChange={event => setProduct({...product,name:event.target.value,sku:ownSku?product.sku:''})}/></label><label className="text-sm">Category<select className={`${inputStyle} mt-1`} required value={product.category} onChange={event => setProduct({...product,category:event.target.value,sku:ownSku?product.sku:''})}><option value="">Select category</option>{categories.filter(category=>category.status==="ACTIVE"||category.code===product.category).map(category=><option key={category.code} value={category.code}>{category.name}{category.status==="INACTIVE"?" (inactive)":""}</option>)}</select></label><div className="text-sm sm:col-span-2"><label htmlFor="product-sku">SKU</label><div className="mt-1 flex gap-2"><input id="product-sku" className={`${inputStyle} font-mono uppercase`} maxLength={40} placeholder="Automatic, e.g. MAT-COT-0001" value={product.sku} onChange={event => { setProduct({...product,sku:event.target.value}); setOwnSku(Boolean(event.target.value)); }}/><button type="button" className={`${secondaryStyle} shrink-0`} onClick={() => void generateSku()}><Wand2 size={15} aria-hidden/> Generate SKU</button></div><p className="mt-1 text-xs text-stone-500">Generate one, type your own, or leave it empty to get one when you save. Each SKU can be used once.</p></div><label className="text-sm sm:col-span-2">Description (optional)<textarea className={`${inputStyle} mt-1`} rows={3} maxLength={1500} value={product.description} onChange={event => setProduct({...product,description:event.target.value})}/></label><div className="flex flex-wrap items-center gap-3 sm:col-span-2">{product.imageUrl && <img src={product.imageUrl} alt="" className="h-16 w-16 rounded-lg object-cover"/>}<button type="button" className={secondaryStyle} onClick={() => setPicking(true)}><ImagePlus size={15}/> {product.imageUrl ? 'Change photo' : 'Add photo'}</button>{product.imageUrl && <button type="button" className="text-xs font-semibold text-rose-600" onClick={() => setProduct({...product,imageUrl:''})}>Remove</button>}</div><h4 className="border-b border-stone-200 pb-1 text-xs font-semibold uppercase tracking-wide text-stone-500 sm:col-span-2 dark:border-stone-800">Price</h4><label className="text-sm">Selling price (₹)<input className={`${inputStyle} mt-1`} type="number" min="0" max="1000000" step="0.01" required value={product.price} onChange={event => setProduct({...product,price:event.target.value})}/></label><label className="text-sm">Cost price (₹, optional)<input className={`${inputStyle} mt-1`} type="number" min="0" max="1000000" step="0.01" value={product.cost} onChange={event => setProduct({...product,cost:event.target.value})}/><span className="text-xs text-stone-500">{product.cost !== '' && Number(product.price) > 0 ? `Profit ₹${(Number(product.price) - Number(product.cost)).toFixed(2)} per ${product.unit || 'unit'} (${Math.round((1 - Number(product.cost) / Number(product.price)) * 100)}%)` : 'Only your staff see this.'}</span></label><h4 className="border-b border-stone-200 pb-1 text-xs font-semibold uppercase tracking-wide text-stone-500 sm:col-span-2 dark:border-stone-800">Stock</h4>{!product.id && <label className="text-sm">Opening stock<input className={`${inputStyle} mt-1`} type="number" min="0" max="100000" step="1" required value={product.openingStock} onChange={event => setProduct({...product,openingStock:event.target.value})}/></label>}<label className="text-sm">Low stock alert at<input className={`${inputStyle} mt-1`} type="number" min="0" max="100000000" step="1" required value={product.reorderLevel} onChange={event => setProduct({...product,reorderLevel:event.target.value})}/></label><label className="text-sm">Unit<input className={`${inputStyle} mt-1`} list="product-units" maxLength={20} required value={product.unit} onChange={event => setProduct({...product,unit:event.target.value})}/><datalist id="product-units">{['pcs','set','pair','box','bottle','kg'].map(unit => <option key={unit} value={unit}/>)}</datalist></label><label className="text-sm">Used for<select className={`${inputStyle} mt-1`} value={product.usage} onChange={event => setProduct({...product,usage:event.target.value as Usage})}><option value="SALE">For sale</option><option value="INTERNAL">YTTC / studio use only (not sold)</option><option value="BOTH">Both: sell, and keep some for YTTC</option></select></label>{product.usage === 'BOTH' && <label className="text-sm">Units to keep for YTTC<input className={`${inputStyle} mt-1`} type="number" min="0" max="100000" step="1" required value={product.keepForStudio} onChange={event => setProduct({...product,keepForStudio:event.target.value})}/><span className="text-xs text-stone-500">These units are never sold in the shop.</span></label>}<h4 className="border-b border-stone-200 pb-1 text-xs font-semibold uppercase tracking-wide text-stone-500 sm:col-span-2 dark:border-stone-800">More</h4><label className="text-sm">Supplier (optional)<input className={`${inputStyle} mt-1`} maxLength={120} list="product-suppliers" value={product.supplier} onChange={event => setProduct({...product,supplier:event.target.value})}/><datalist id="product-suppliers">{[...new Set(items.flatMap(item => item.supplier ?? []))].map(name => <option key={name} value={name}/>)}</datalist></label><label className="text-sm">Barcode (optional)<input className={`${inputStyle} mt-1`} maxLength={120} value={product.barcode} onChange={event => setProduct({...product,barcode:event.target.value})}/></label><label className="text-sm">Status<select className={`${inputStyle} mt-1`} value={product.status} onChange={event => setProduct({...product,status:event.target.value})}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label></div>}
      <div className="mt-5 flex justify-end gap-2 border-t border-stone-200 pt-4 dark:border-stone-800"><button type="button" className={secondaryStyle} onClick={() => setForm(null)}>Cancel</button><button type="submit" disabled={busy} className={buttonStyle}>{busy ? 'Saving…' : form === 'category' ? 'Save category' : 'Save product'}</button></div>
    </form></FormModal>}

    {view === 'categories' && <section className={cardStyle}><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-bold">Category master</h3><p className="text-sm text-stone-500">Manage the categories shown in product forms and accepted in CSV uploads.</p></div><button className={buttonStyle} onClick={()=>startCategory()}><Plus size={15} className="mr-1"/> Add category</button></div><div className="mt-4 grid gap-3 sm:grid-cols-2">{categories.map(category=><article key={category.id} className="rounded-xl border border-stone-200 p-4 dark:border-stone-700"><div className="flex items-start justify-between gap-2"><div><h4 className="font-semibold">{category.name}</h4><p className="text-xs text-stone-500">Code: {category.code} · Order: {category.sortOrder}</p></div><span className={category.status==='ACTIVE'?'rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-900':'rounded-full bg-stone-100 px-2 py-1 text-xs font-semibold text-stone-600'}>{category.status==='ACTIVE'?'Active':'Inactive'}</span></div><div className="mt-3 flex items-center justify-between"><span className="text-xs text-stone-500">{category.productCount} products</span><button className={secondaryStyle} onClick={()=>startCategory(category)}>Edit</button></div></article>)}</div>{categories.length===0&&<p className="py-8 text-center text-stone-500">No categories yet. Add the first category before creating products.</p>}</section>}
    {view === 'catalog' && <section className={cardStyle}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-lg font-bold">Products</h3><p className="text-sm text-stone-500">{filtered.length} of {items.length} shown</p></div>
        <div className="flex flex-wrap gap-2">
          {reorder.length > 0 && <button className={secondaryStyle} onClick={() => exportCsv('reorder-list', ['sku','name','supplier','onHand','reorderLevel','sold30Days','suggestedOrder','unit','cost'], exportRows(reorder))}><Download size={15}/> Reorder list ({reorder.length})</button>}
          <button className={secondaryStyle} onClick={() => exportCsv('inventory', ['sku','barcode','name','category','supplier','unit','cost','price','usage','onHand','reserved','keepForStudio','sellable','reorderLevel','sold30Days','stockValue','status'], exportRows(filtered))}><Download size={15}/> Export</button>
          <button className={buttonStyle} onClick={() => startProduct()}><Plus size={15}/> Add product</button>
        </div>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative sm:col-span-2 lg:col-span-6"><Search size={16} className="absolute left-3 top-3 text-stone-400" aria-hidden/><input aria-label="Search products" className={`${inputStyle} pl-9`} value={search} onChange={event => pick(setSearch)(event.target.value)} placeholder="Search name, SKU, barcode or supplier"/></div>
        <select aria-label="Category" className={`${inputStyle} lg:col-span-2`} value={categoryFilter} onChange={event => pick(setCategoryFilter)(event.target.value)}><option value="">All categories</option>{categories.map(category => <option key={category.code} value={category.code}>{category.name} ({category.productCount})</option>)}</select>
        <select aria-label="Stock level" className={inputStyle} value={stockFilter} onChange={event => pick(setStockFilter)(event.target.value as StockFilter)}><option value="ALL">Any stock</option><option value="IN">In stock</option><option value="LOW">Low stock</option><option value="OUT">Out of stock</option></select>
        <select aria-label="Used for" className={inputStyle} value={usageFilter} onChange={event => pick(setUsageFilter)(event.target.value as Usage | '')}><option value="">Any use</option>{(Object.keys(USAGE) as Usage[]).map(key => <option key={key} value={key}>{USAGE[key]}</option>)}</select>
        <select aria-label="Status" className={inputStyle} value={statusFilter} onChange={event => pick(setStatusFilter)(event.target.value as 'ACTIVE' | 'INACTIVE' | '')}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="">All statuses</option></select>
        <select aria-label="Sort by" className={inputStyle} value={sort} onChange={event => pick(setSort)(event.target.value as Sort)}><option value="NEW">Newest first</option><option value="NAME">Name A–Z</option><option value="STOCK">Lowest stock</option><option value="SOLD">Best selling</option><option value="VALUE">Highest value</option></select>
      </div>
      {filtering && <button type="button" className="mt-2 text-sm font-semibold text-emerald-700 underline dark:text-emerald-300" onClick={clearFilters}>Clear filters</button>}
      {loading && !items.length ? <p className="py-8 text-center text-stone-500">Loading inventory…</p> : !rows.length ? <p className="py-8 text-center text-stone-500">{items.length ? 'No matching products.' : 'No products yet. Add one or upload a CSV.'}</p> : <>
        <div className="mt-4 hidden overflow-x-auto lg:block"><table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 text-xs uppercase text-stone-500 dark:border-stone-700"><tr><th className="py-2 pr-3 font-medium">Product</th><th className="p-2 font-medium">Category</th><th className="p-2 text-right font-medium">Price / cost</th><th className="p-2 text-right font-medium">On hand</th><th className="p-2 text-right font-medium">Can sell</th><th className="p-2 text-right font-medium">Sold 30d</th><th className="p-2 font-medium">Status</th><th className="p-2"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{rows.map(item => <tr key={item.id} className="border-b border-stone-100 align-middle dark:border-stone-800">
            <td className="py-3 pr-3"><div className="flex items-center gap-3">{photo(item)}<div className="min-w-0"><p className="font-semibold">{item.name}</p><p className="font-mono text-xs text-stone-500">{item.sku}</p></div></div></td>
            <td className="p-2">{categoryNames.get(item.category) ?? item.category}<span className="block text-xs text-stone-500">{USAGE[item.usage]}</span></td>
            <td className="whitespace-nowrap p-2 text-right tabular-nums">{money(item.priceMinor)}<span className="block text-xs text-stone-500">{item.costMinor === null ? 'No cost' : money(item.costMinor)}</span></td>
            <td className="whitespace-nowrap p-2 text-right tabular-nums"><strong>{item.onHand}</strong> {item.unit}{item.reserved > 0 && <span className="block text-xs text-amber-700">{item.reserved} on hold</span>}</td>
            <td className="p-2 text-right tabular-nums">{item.usage === 'INTERNAL' ? '—' : item.sellable}{item.usage === 'BOTH' && <span className="block text-xs text-stone-500">{item.keepForStudio} for YTTC</span>}</td>
            <td className="p-2 text-right tabular-nums">{item.sold30Days}</td>
            <td className="p-2">{badge(item)}</td>
            <td className="py-2 pl-2"><div className="flex justify-end gap-1.5">{actions(item)}</div></td>
          </tr>)}</tbody>
        </table></div>
        <ul className="mt-4 space-y-3 lg:hidden">{rows.map(item => <li key={item.id} className="rounded-xl border border-stone-200 p-4 dark:border-stone-700">
          <div className="flex items-start gap-3">{photo(item)}<div className="min-w-0 flex-1"><p className="font-semibold">{item.name}</p><p className="break-all font-mono text-xs text-stone-500">{item.sku}</p><p className="text-xs text-stone-500">{categoryNames.get(item.category) ?? item.category} · {USAGE[item.usage]}</p></div>{badge(item)}</div>
          <dl className="mt-3 grid grid-cols-3 gap-2 text-sm"><div><dt className="text-xs text-stone-500">Price</dt><dd className="font-semibold">{money(item.priceMinor)}</dd></div><div><dt className="text-xs text-stone-500">On hand</dt><dd className="font-semibold">{item.onHand} {item.unit}{item.reserved > 0 && <span className="block text-xs font-normal text-amber-700">{item.reserved} on hold</span>}</dd></div><div><dt className="text-xs text-stone-500">Can sell</dt><dd className="font-semibold">{item.usage === 'INTERNAL' ? '—' : item.sellable}</dd></div></dl>
          <div className="mt-3 flex flex-wrap gap-2">{actions(item)}</div>
        </li>)}</ul>
        {pages > 1 && <div className="mt-4 flex items-center justify-end gap-3 text-sm"><button className={secondaryStyle} disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button><span>Page {current} of {pages}</span><button className={secondaryStyle} disabled={current === pages} onClick={() => setPage(current + 1)}>Next</button></div>}
      </>}
    </section>}
    {view === 'stock' && <StockLedger key={ledgerKey} token={token} tenant={tenant} products={items} onRecord={() => startStock()} />}
    {stocking && <StockForm token={token} tenant={tenant} products={items} item={stocking.item} initialAction={stocking.action} onClose={() => setStocking(null)} onSaved={(text) => { setStocking(null); setMessage(text); setLedgerKey(n => n + 1); void load(); }} />}

    {view === 'orders' && canSell && <ShopOrders token={token} tenant={tenant} onChange={() => void load()} />}
    {view === 'kit' && canManage && <YttcKit token={token} tenant={tenant} onChange={() => void load()} />}
    {picking && <PhotoPicker purpose="PRODUCT" token={token} tenant={tenant} onClose={() => setPicking(false)} onPick={(imageUrl) => { setProduct((p) => ({ ...p, imageUrl })); setPicking(false); }} />}

    {detail && <FormModal eyebrow={detail.product.sku} title={`${detail.product.name} · Product history`} subtitle={`${detail.onHand} on hand · ${money(detail.product.priceMinor)} selling price · low stock alert at ${detail.product.reorderLevel}`} onClose={() => { setDetail(null); setSelectedId(''); }}><section><div><div><h4 className="font-semibold">Stock movements ({detail.movementCount})</h4><div className="mt-2 max-h-80 space-y-2 overflow-y-auto">{detail.movements.length ? detail.movements.map(row => <div key={row.id} className="flex justify-between gap-2 border-b py-2 text-sm"><span>{row.reason}<span className="block text-xs text-stone-500">{MOVEMENT_LABELS[row.type] ?? row.type} · {date(row.createdAt)}{row.unitCostMinor !== null ? ` · ${money(row.unitCostMinor)} each` : ''}</span></span><strong className={row.kind === 'IN' ? 'text-emerald-700' : 'text-amber-700'}>{row.kind === 'IN' ? '+' : '−'}{row.quantity}</strong></div>) : <p className="text-sm text-stone-500">No movements yet.</p>}</div>{detail.movementCount > detail.movements.length && <p className="mt-2 text-xs text-stone-500">Showing latest {detail.movements.length} movements.</p>}</div></div></section></FormModal>}
  </div>;
}
