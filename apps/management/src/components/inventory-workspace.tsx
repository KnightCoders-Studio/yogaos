'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Package, Plus, Search, Upload, Warehouse } from 'lucide-react';
import { buttonStyle, cardStyle, exportCsv, inputStyle, instituteRequest, secondaryStyle } from '../lib/institute-api';
import { INVENTORY_HEADERS, parseInventoryCsv, type InventoryImportType } from '../lib/inventory-csv';

type Item = { id: string; sku: string; name: string; category: string; priceMinor: number; reorderLevel: number; status: string; onHand: number; lowStock: boolean; lastMovementAt: string | null };
type Movement = { id: string; productId: string; kind: string; quantity: number; reason: string; createdAt: string };
type Category = { id: string; code: string; name: string; status: string; sortOrder: number; productCount: number };
type Detail = { product: Item; onHand: number; movements: Movement[]; movementCount: number };
type View = 'catalog' | 'stock' | 'categories';
type Form = 'product' | 'stock' | 'bulk' | 'category' | null;
const money = (minor: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(minor / 100);
const date = (value: string) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Could not complete the action';

export function InventoryWorkspace({ token, tenant, initialSection }: { token: string; tenant: string; initialSection: string }) {
  const [view, setView] = useState<View>(initialSection === 'stock' ? 'stock' : 'catalog');
  const [form, setForm] = useState<Form>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'LOW' | 'OUT' | 'INACTIVE'>('ALL');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [product, setProduct] = useState({ id: '', name: '', category: '', price: '', reorderLevel: '5', status: 'ACTIVE' });
  const [categoryDraft, setCategoryDraft] = useState({ id: '', name: '', status: 'ACTIVE', sortOrder: '100' });
  const [movement, setMovement] = useState({ productId: '', kind: 'IN', quantity: '1', reason: '' });
  const [importType, setImportType] = useState<InventoryImportType>('PRODUCTS');
  const [importRows, setImportRows] = useState<Record<string, string | number>[]>([]);
  const [fileName, setFileName] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [catalog, categoryMaster, ledger] = await Promise.all([
        instituteRequest<Item[]>('/institute/inventory/summary', token, tenant),
        instituteRequest<Category[]>('/institute/inventory/categories', token, tenant),
        view === 'stock' ? instituteRequest<Movement[]>(`/institute/stock?page=${page}`, token, tenant) : Promise.resolve([]),
      ]);
      setItems(catalog); setCategories(categoryMaster); setMovements(ledger);
      setError('');
    } catch (caught) { setError(errorText(caught)); }
    finally { setLoading(false); }
  }, [token, tenant, view, page]);
  useEffect(() => { void load(); }, [load]);

  async function showDetail(id: string) {
    setSelectedId(id); setDetail(null); setError('');
    try { setDetail(await instituteRequest<Detail>(`/institute/inventory/product/${id}`, token, tenant)); }
    catch (caught) { setError(errorText(caught)); }
  }
  function startProduct(item?: Item) {
    setProduct(item ? { id: item.id, name: item.name, category: item.category, price: String(item.priceMinor / 100), reorderLevel: String(item.reorderLevel), status: item.status } : { id: '', name: '', category: categories.find(category => category.status === 'ACTIVE')?.code ?? '', price: '', reorderLevel: '5', status: 'ACTIVE' });
    setForm('product'); setError('');
  }
  function startCategory(category?: Category) {
    setCategoryDraft(category ? { id: category.id, name: category.name, status: category.status, sortOrder: String(category.sortOrder) } : { id: '', name: '', status: 'ACTIVE', sortOrder: '100' });
    setForm('category'); setError('');
  }
  function startStock(item?: Item, kind = 'IN') {
    setMovement({ productId: item?.id ?? '', kind, quantity: '1', reason: '' }); setForm('stock'); setError('');
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!form || form === 'bulk') return;
    setBusy(true); setError(''); setMessage('');
    try {
      if (form === 'category') {
        await instituteRequest(`/institute/inventory/categories${categoryDraft.id ? `/${categoryDraft.id}` : ''}`, token, tenant, categoryDraft.id ? 'PATCH' : 'POST', { name: categoryDraft.name, status: categoryDraft.status, sortOrder: Number(categoryDraft.sortOrder) });
        setMessage(categoryDraft.id ? 'Category updated.' : 'Category added to the master.');
      } else if (form === 'product') {
        const price = Number(product.price);
        if (!Number.isFinite(price) || price < 0 || Math.round(price * 100) !== price * 100) throw new Error('Enter a price with up to two decimal places');
        await instituteRequest(`/institute/products${product.id ? `/${product.id}` : ''}`, token, tenant, product.id ? 'PATCH' : 'POST', { name: product.name, category: product.category, priceMinor: Math.round(price * 100), reorderLevel: Number(product.reorderLevel), status: product.status });
        setMessage(product.id ? 'Product updated.' : 'Product created with an automatic SKU.');
      } else {
        await instituteRequest('/institute/stock', token, tenant, 'POST', { productId: movement.productId, kind: movement.kind, quantity: Number(movement.quantity), reason: movement.reason });
        setMessage('Stock movement recorded.');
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
  const byId = new Map(items.map(item => [item.id, item]));
  const categoryNames = new Map(categories.map(category => [category.code, category.name]));
  const filtered = items.filter(item => `${item.name} ${item.sku} ${item.category} ${categoryNames.get(item.category) ?? ''}`.toLowerCase().includes(search.toLowerCase()) && (
    stockFilter === 'ALL' || stockFilter === 'LOW' && item.lowStock || stockFilter === 'OUT' && item.status === 'ACTIVE' && item.onHand === 0 || stockFilter === 'INACTIVE' && item.status !== 'ACTIVE'
  ));
  const stockTotal = items.reduce((sum, item) => sum + item.onHand, 0);

  return <div className="space-y-5">
    <section className="rounded-2xl bg-gradient-to-br from-stone-950 via-emerald-950 to-emerald-800 p-5 text-white sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.2em] text-emerald-300">Inventory</p><h2 className="mt-2 text-2xl font-bold sm:text-3xl">Inventory management</h2><p className="mt-2 max-w-xl text-sm text-emerald-100">Manage products and stock movements from one place. Every product receives an automatic SKU.</p></div><button className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-emerald-950" onClick={() => { setForm('bulk'); setError(''); }}><Upload size={16}/> Bulk upload</button></div>
    </section>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {[{ label: 'Products', value: items.length, icon: Package }, { label: 'Units on hand', value: stockTotal, icon: Warehouse }, { label: 'Low stock', value: items.filter(item => item.lowStock).length, icon: Warehouse }].map(card => <div key={card.label} className={cardStyle}><card.icon size={18} className="text-emerald-600"/><p className="mt-3 text-xs text-stone-500">{card.label}</p><strong className="text-2xl tabular-nums">{card.value}</strong></div>)}
    </div>
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Inventory sections">{([['catalog','Products'],['categories','Category master'],['stock','Stock ledger']] as [View,string][]).map(([key,label]) => <button key={key} role="tab" aria-selected={view===key} className={view===key ? buttonStyle : secondaryStyle} onClick={() => { setView(key); setPage(1); setForm(null); setDetail(null); }}>{label}</button>)}</div>
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {message && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}

    {form === 'bulk' && <section className={cardStyle}><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-bold">Bulk upload</h3><p className="text-sm text-stone-500">Download a template, fill it, preview the rows, then import. The whole file is saved together. Product prices use INR. Use an active category code from Category master. Stock uploads use an existing SKU and IN or OUT movement.</p><p className="mt-2 text-xs text-stone-500">Active codes: {categories.filter(category=>category.status==="ACTIVE").map(category=>`${category.code} (${category.name})`).join(", ")||"Create a category first"}</p></div><button className={secondaryStyle} onClick={() => setForm(null)}>Close</button></div><div className="mt-4 flex flex-wrap gap-2">{(['PRODUCTS','STOCK'] as const).map(type => <button key={type} className={importType===type?buttonStyle:secondaryStyle} onClick={() => { setImportType(type); setImportRows([]); setFileName(''); setError(''); }}>{type === 'PRODUCTS' ? 'New products + opening stock' : 'Stock receipts / issues'}</button>)}</div><div className="mt-4 flex flex-wrap items-center gap-3"><button className={secondaryStyle} onClick={() => exportCsv(`inventory-${importType.toLowerCase()}-template`, INVENTORY_HEADERS[importType], [])}><Download size={15} className="mr-2"/> Download CSV template</button><label className={secondaryStyle}>Choose CSV<input type="file" accept=".csv,text/csv" className="sr-only" onChange={event => void chooseFile(event.target.files?.[0])}/></label><span className="text-xs text-stone-500">{fileName || 'Max 500 rows · 1 MB'}</span></div>{importRows.length>0 && <><p className="mt-4 text-sm font-semibold">{importRows.length} rows ready · previewing first 5</p><div className="mt-2 overflow-x-auto"><table className="min-w-full text-left text-xs"><thead><tr>{Object.keys(importRows[0]!).map(key => <th key={key} className="border-b p-2">{key}</th>)}</tr></thead><tbody>{importRows.slice(0,5).map((row,index)=><tr key={index}>{Object.values(row).map((value,column)=><td key={column} className="border-b p-2">{String(value)}</td>)}</tr>)}</tbody></table></div><button className={`${buttonStyle} mt-4`} disabled={busy} onClick={() => void upload()}>{busy ? 'Importing…' : `Import ${importRows.length} rows`}</button></>}</section>}

    {form && form !== 'bulk' && <form onSubmit={event => void save(event)} className={cardStyle}><div className="flex items-center justify-between"><h3 className="text-lg font-bold">{form === 'category' ? categoryDraft.id ? 'Edit category' : 'Add category' : form === 'product' ? product.id ? 'Edit product' : 'Add product' : 'Record stock movement'}</h3><button type="button" className={secondaryStyle} onClick={() => setForm(null)}>Close</button></div>
      {form === 'category' && <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm">Category name<input className={`${inputStyle} mt-1`} required minLength={2} maxLength={80} value={categoryDraft.name} onChange={event=>setCategoryDraft({...categoryDraft,name:event.target.value})}/></label><label className="text-sm">Display order<input className={`${inputStyle} mt-1`} type="number" min="0" max="10000" step="1" required value={categoryDraft.sortOrder} onChange={event=>setCategoryDraft({...categoryDraft,sortOrder:event.target.value})}/></label><label className="text-sm">Status<select className={`${inputStyle} mt-1`} value={categoryDraft.status} onChange={event=>setCategoryDraft({...categoryDraft,status:event.target.value})}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label><p className="self-end text-xs text-stone-500">Code is generated from the name and stays fixed when renamed. Inactive categories remain on existing products.</p></div>}      {form === 'product' && <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm">Product name<input className={`${inputStyle} mt-1`} required maxLength={2048} value={product.name} onChange={event => setProduct({...product,name:event.target.value})}/></label><label className="text-sm">Category<select className={`${inputStyle} mt-1`} required value={product.category} onChange={event => setProduct({...product,category:event.target.value})}><option value="">Select category</option>{categories.filter(category=>category.status==="ACTIVE"||category.code===product.category).map(category=><option key={category.code} value={category.code}>{category.name}{category.status==="INACTIVE"?" (inactive)":""}</option>)}</select></label><label className="text-sm">Selling price (₹)<input className={`${inputStyle} mt-1`} type="number" min="0" max="1000000" step="0.01" required value={product.price} onChange={event => setProduct({...product,price:event.target.value})}/></label><label className="text-sm">Low stock alert at<input className={`${inputStyle} mt-1`} type="number" min="0" max="100000000" step="1" required value={product.reorderLevel} onChange={event => setProduct({...product,reorderLevel:event.target.value})}/></label><label className="text-sm">Status<select className={`${inputStyle} mt-1`} value={product.status} onChange={event => setProduct({...product,status:event.target.value})}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label><p className="self-end text-xs text-stone-500">SKU is assigned automatically. Add opening stock after saving or use bulk upload.</p></div>}
      {form === 'stock' && <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm">Product<select className={`${inputStyle} mt-1`} required value={movement.productId} onChange={event => setMovement({...movement,productId:event.target.value})}><option value="">Select product</option>{items.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sku} · {item.onHand} on hand</option>)}</select></label><label className="text-sm">Movement<select className={`${inputStyle} mt-1`} value={movement.kind} onChange={event => setMovement({...movement,kind:event.target.value})}><option value="IN">Receive stock (IN)</option><option value="OUT">Issue / correct stock (OUT)</option></select></label><label className="text-sm">Quantity<input className={`${inputStyle} mt-1`} type="number" min="1" max="100000" step="1" required value={movement.quantity} onChange={event => setMovement({...movement,quantity:event.target.value})}/></label><label className="text-sm">Reason / reference<input className={`${inputStyle} mt-1`} required maxLength={2048} placeholder="Supplier receipt, damaged, adjustment…" value={movement.reason} onChange={event => setMovement({...movement,reason:event.target.value})}/></label></div>}
      <button type="submit" disabled={busy} className={`${buttonStyle} mt-4`}>{busy ? 'Saving…' : form === 'stock' ? 'Record movement' : form === 'category' ? 'Save category' : 'Save product'}</button>
    </form>}

    {view === 'categories' && <section className={cardStyle}><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-bold">Category master</h3><p className="text-sm text-stone-500">Manage the categories shown in product forms and accepted in CSV uploads.</p></div><button className={buttonStyle} onClick={()=>startCategory()}><Plus size={15} className="mr-1"/> Add category</button></div><div className="mt-4 grid gap-3 sm:grid-cols-2">{categories.map(category=><article key={category.id} className="rounded-xl border border-stone-200 p-4 dark:border-stone-700"><div className="flex items-start justify-between gap-2"><div><h4 className="font-semibold">{category.name}</h4><p className="text-xs text-stone-500">Code: {category.code} · Order: {category.sortOrder}</p></div><span className={category.status==='ACTIVE'?'rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-900':'rounded-full bg-stone-100 px-2 py-1 text-xs font-semibold text-stone-600'}>{category.status==='ACTIVE'?'Active':'Inactive'}</span></div><div className="mt-3 flex items-center justify-between"><span className="text-xs text-stone-500">{category.productCount} products</span><button className={secondaryStyle} onClick={()=>startCategory(category)}>Edit</button></div></article>)}</div>{categories.length===0&&<p className="py-8 text-center text-stone-500">No categories yet. Add the first category before creating products.</p>}</section>}    {view === 'catalog' && <section className={cardStyle}><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-bold">Product catalog</h3><p className="text-sm text-stone-500">Price and stock availability for every SKU</p></div><div className="flex flex-wrap gap-2"><button className={secondaryStyle} onClick={() => exportCsv('inventory-catalog', ['sku','name','category','priceMinor','onHand','reorderLevel','status'], filtered)}><Download size={15} className="mr-1"/> Export</button><button className={buttonStyle} onClick={() => startProduct()}><Plus size={15} className="mr-1"/> Add product</button></div></div><div className="relative mt-4"><Search size={16} className="absolute left-3 top-3 text-stone-400"/><input className={`${inputStyle} pl-9`} value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by name, SKU or category"/></div><div className="mt-3 flex flex-wrap gap-2">{([["ALL","All"],["LOW","Low stock"],["OUT","Out of stock"],["INACTIVE","Inactive"]] as const).map(([key,label])=><button key={key} className={stockFilter===key?buttonStyle:secondaryStyle} onClick={()=>setStockFilter(key)}>{label}</button>)}</div>{loading ? <p className="py-8 text-center text-stone-500">Loading inventory…</p> : filtered.length === 0 ? <p className="py-8 text-center text-stone-500">{items.length ? 'No matching products.' : 'No products yet. Add one or upload a CSV.'}</p> : <div className="mt-4 grid gap-3 xl:grid-cols-2">{filtered.map(item => <article key={item.id} className="rounded-xl border border-stone-200 p-4 dark:border-stone-700"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{categoryNames.get(item.category) ?? item.category} · {item.sku}</p><h4 className="mt-1 font-bold">{item.name}</h4></div><span className={`rounded-full px-2 py-1 text-xs font-semibold ${item.status !== 'ACTIVE' ? 'bg-stone-100 text-stone-600' : item.lowStock ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>{item.status !== 'ACTIVE' ? 'Inactive' : item.lowStock ? 'Low stock' : 'In stock'}</span></div><div className="mt-4 grid grid-cols-2 gap-3 text-sm"><div><span className="block text-xs text-stone-500">Selling price</span><strong>{money(item.priceMinor)}</strong></div><div><span className="block text-xs text-stone-500">On hand</span><strong>{item.onHand}</strong></div></div><div className="mt-4 flex flex-wrap gap-2"><button className={secondaryStyle} onClick={() => void showDetail(item.id)}>Track product</button><button className={secondaryStyle} onClick={() => startProduct(item)}>Edit</button><button className={secondaryStyle} onClick={() => startStock(item)}>Receive</button></div></article>)}</div>}</section>}
    {view === 'stock' && <section className={cardStyle}><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-bold">Stock ledger</h3><p className="text-sm text-stone-500">Receipts and stock issues remain in the audit trail.</p></div><button className={buttonStyle} onClick={() => startStock()}><Plus size={15} className="mr-1"/> Record movement</button></div><div className="mt-4 space-y-2">{loading ? <p>Loading movements…</p> : movements.length ? movements.map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-700"><div><strong>{byId.get(row.productId)?.name ?? row.productId}</strong><p className="text-xs text-stone-500">{byId.get(row.productId)?.sku} · {row.reason} · {date(row.createdAt)}</p></div><strong className={row.kind === 'IN' ? 'text-emerald-700' : 'text-amber-700'}>{row.kind === 'IN' ? '+' : '−'}{row.quantity}</strong></div>) : <p className="py-8 text-center text-stone-500">No stock movements yet.</p>}</div><div className="mt-4 flex justify-end gap-2"><button className={secondaryStyle} disabled={page===1||loading} onClick={() => setPage(page-1)}>Previous</button><button className={secondaryStyle} disabled={movements.length<100||loading} onClick={() => setPage(page+1)}>Next</button></div></section>}

    {detail && <section className={cardStyle}><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold uppercase text-emerald-700">{detail.product.sku}</p><h3 className="text-xl font-bold">{detail.product.name} · Product history</h3><p className="mt-1 text-sm text-stone-500">{detail.onHand} on hand · {money(detail.product.priceMinor)} selling price · reorder at {detail.product.reorderLevel}</p></div><button className={secondaryStyle} onClick={() => { setDetail(null); setSelectedId(''); }}>Close</button></div><div className="mt-5"><div><h4 className="font-semibold">Stock movements ({detail.movementCount})</h4><div className="mt-2 max-h-80 space-y-2 overflow-y-auto">{detail.movements.length ? detail.movements.map(row => <div key={row.id} className="flex justify-between gap-2 border-b py-2 text-sm"><span>{row.reason}<span className="block text-xs text-stone-500">{date(row.createdAt)}</span></span><strong className={row.kind === 'IN' ? 'text-emerald-700' : 'text-amber-700'}>{row.kind === 'IN' ? '+' : '−'}{row.quantity}</strong></div>) : <p className="text-sm text-stone-500">No movements yet.</p>}</div>{detail.movementCount > detail.movements.length && <p className="mt-2 text-xs text-stone-500">Showing latest {detail.movements.length} movements.</p>}</div></div></section>}
  </div>;
}
