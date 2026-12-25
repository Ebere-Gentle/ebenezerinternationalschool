import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Package, Plus, Upload, RefreshCw, Boxes, ClipboardCheck, Search, ImagePlus, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../config/supabase/client';

type SchoolClass = { id: string; name: string; branch_id: string };
type Category = { id: string; name: string; description?: string | null };
type Product = { id: string; name: string; description: string | null; image_url: string | null; stock_on_hand: number; stock_reserved: number; track_inventory: boolean; category?: { name: string } | null; prices?: { class_id: string; price: number; is_available: boolean }[] };
type StoreOrder = { id: string; order_number: string; status: string; subtotal: number; amount_paid: number; created_at: string; student?: { first_name: string; last_name: string; student_id: string } | null; items: { id: string; product_name: string; quantity: number; quantity_collected: number; unit_price: number }[] };

const money = (n: number) => new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0}).format(n||0);

const StoreManagement: React.FC = () => {
  const { user } = useAuth();
  const normalizedRole = String(user?.role || '').trim().toLowerCase().replace(/[\\s-]+/g, '_');
  const canManageStore = normalizedRole === 'branch_admin' || normalizedRole === 'record_keeper';
  const [branchId,setBranchId]=useState(user?.branch_id||'');
  const [classes,setClasses]=useState<SchoolClass[]>([]);
  const [categories,setCategories]=useState<Category[]>([]);
  const [products,setProducts]=useState<Product[]>([]);
  const [orders,setOrders]=useState<StoreOrder[]>([]);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [tab,setTab]=useState<'products'|'orders'>('products');
  const [search,setSearch]=useState('');
  const [categoryName,setCategoryName]=useState('');
  const [categoryDescription,setCategoryDescription]=useState('');
  const [name,setName]=useState('');
  const [description,setDescription]=useState('');
  const [categoryId,setCategoryId]=useState('');
  const [stock,setStock]=useState('0');
  const [unit,setUnit]=useState('piece');
  const [trackInventory,setTrackInventory]=useState(true);
  const [imageFile,setImageFile]=useState<File|null>(null);
  const [classPrices,setClassPrices]=useState<Record<string,string>>({});
  const [bulkPrice,setBulkPrice]=useState('');

  const load=useCallback(async()=>{
    if(!user?.id)return;
    setLoading(true);
    try{
      let resolvedBranch=branchId;
      if(!resolvedBranch){
        const {data,error}=await supabase.from('users').select('branch_id').eq('id',user.id).single();
        if(error)throw error;
        resolvedBranch=data.branch_id;
        setBranchId(resolvedBranch);
      }
      const [classRes,catRes,productRes,orderRes]=await Promise.all([
        supabase.from('classes').select('id,name,branch_id').eq('branch_id',resolvedBranch).order('name'),
        supabase.from('store_categories').select('id,name,description').eq('branch_id',resolvedBranch).order('sort_order'),
        supabase.from('store_products').select('id,name,description,image_url,stock_on_hand,stock_reserved,track_inventory,category:store_categories(name),prices:store_product_class_prices(class_id,price,is_available)').eq('branch_id',resolvedBranch).order('created_at',{ascending:false}),
        supabase.from('store_orders').select('id,order_number,status,subtotal,amount_paid,created_at,student:students(first_name,last_name,student_id),items:store_order_items(id,product_name,quantity,quantity_collected,unit_price)').eq('branch_id',resolvedBranch).order('created_at',{ascending:false}).limit(100)
      ]);
      if(classRes.error)throw classRes.error;if(catRes.error)throw catRes.error;if(productRes.error)throw productRes.error;if(orderRes.error)throw orderRes.error;
      setClasses(classRes.data||[]);setCategories(catRes.data||[]);setProducts((productRes.data||[]) as unknown as Product[]);setOrders((orderRes.data||[]) as unknown as StoreOrder[]);
      if(!categoryId&&catRes.data?.[0])setCategoryId(catRes.data[0].id);
    }catch(e:any){console.error(e);toast.error(e.message||'Unable to load store management');}
    finally{setLoading(false);}
  },[user?.id,branchId,categoryId]);

  useEffect(()=>{void load();},[load]);
  const visibleProducts=useMemo(()=>products.filter(p=>p.name.toLowerCase().includes(search.toLowerCase())),[products,search]);

  const createCategory=async()=>{
    if(!categoryName.trim()||!branchId)return;
    setSaving(true);
    try{
      const {data,error}=await supabase.from('store_categories').insert({branch_id:branchId,name:categoryName.trim(),description:categoryDescription.trim()||null,created_by:user?.id}).select('id').single();
      if(error)throw error;
      setCategoryName('');setCategoryDescription('');setCategoryId(data.id);toast.success('Store collection created');await load();
    }catch(e:any){toast.error(e.message||'Unable to create collection');}
    finally{setSaving(false);}
  };

  const uploadImage=async()=>{
    if(!imageFile||!branchId)return null;
    const ext=imageFile.name.split('.').pop()?.toLowerCase()||'jpg';
    const path=`${branchId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const {error}=await supabase.storage.from('store-products').upload(path,imageFile,{upsert:false,contentType:imageFile.type});
    if(error)throw error;
    return supabase.storage.from('store-products').getPublicUrl(path).data.publicUrl;
  };

  const createProduct=async()=>{
    if(!name.trim()||!categoryId){toast.error('Enter an item name and choose a collection');return;}
    const selected=Object.entries(classPrices).filter(([,v])=>v.trim()!==''&&Number(v)>=0);
    if(!selected.length){toast.error('Set a price for at least one class');return;}
    setSaving(true);
    try{
      const imageUrl=await uploadImage();
      const {data,error}=await supabase.from('store_products').insert({
        branch_id:branchId,category_id:categoryId,name:name.trim(),description:description.trim()||null,
        image_url:imageUrl,stock_on_hand:Math.max(0,Number(stock)||0),track_inventory:trackInventory,unit_label:unit,created_by:user?.id
      }).select('id').single();
      if(error)throw error;
      const priceRows=selected.map(([class_id,value])=>({product_id:data.id,class_id,price:Number(value),is_available:true}));
      const priceResult=await supabase.from('store_product_class_prices').insert(priceRows);
      if(priceResult.error)throw priceResult.error;
      setName('');setDescription('');setStock('0');setImageFile(null);setClassPrices({});setBulkPrice('');
      toast.success('Store item published with class pricing');await load();
    }catch(e:any){console.error(e);toast.error(e.message||'Unable to save store item');}
    finally{setSaving(false);}
  };

  const restock=async(product:Product)=>{
    const raw=window.prompt('How many ' + product.name + ' units are being added to stock?','1');
    if(raw===null)return;
    const quantity=Number(raw);
    if(!Number.isInteger(quantity)||quantity<1){toast.error('Enter a positive whole number');return;}
    try{
      const {error}=await supabase.from('store_products').update({stock_on_hand:product.stock_on_hand+quantity,updated_at:new Date().toISOString()}).eq('id',product.id);
      if(error)throw error;
      toast.success('Added ' + quantity + ' units to stock');
      await load();
    }catch(e:any){toast.error(e.message||'Unable to update stock');}
  };
  const collect=async(itemId:string,remaining:number)=>{
    const raw=window.prompt(`How many units are being collected? (Remaining: ${remaining})`,String(remaining));
    if(raw===null)return;
    const qty=Number(raw);
    if(!Number.isInteger(qty)||qty<1||qty>remaining){toast.error('Enter a valid collection quantity');return;}
    const notes=window.prompt('Optional collection note:')||null;
    try{
      const {error}=await supabase.rpc('collect_store_order_item',{p_order_item_id:itemId,p_quantity:qty,p_notes:notes});
      if(error)throw error;
      toast.success('Collection recorded');await load();
    }catch(e:any){toast.error(e.message||'Unable to record collection');}
  };

  if (!canManageStore) return <div className="max-w-2xl mx-auto rounded-2xl border bg-white p-8 text-center"><Package className="mx-auto text-indigo-500 mb-3" size={40}/><h1 className="text-xl font-bold text-gray-900">Store management restricted</h1><p className="mt-2 text-sm text-gray-500">Only your branch administrator and record keeper can manage School Store collections, products, stock and orders.</p></div>;

  if(loading)return <div className="min-h-[50vh] grid place-items-center"><RefreshCw className="animate-spin text-indigo-600" size={28}/> </div>;

  return <div className="space-y-6 pb-10">
    <div className="rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-900 to-blue-800 text-white p-6 md:p-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"><div><p className="text-indigo-200 text-xs uppercase tracking-widest font-bold">Inventory and sales</p><h1 className="text-3xl font-black mt-1">School Store Management</h1><p className="text-indigo-100 mt-2">Create collections, publish class-priced items, monitor stock and release paid orders.</p></div><div className="rounded-2xl bg-white/10 p-4"><Boxes size={28}/><p className="text-2xl font-extrabold mt-2">{products.length}</p><p className="text-xs text-indigo-100">Store items</p></div></div>
    </div>
    <div className="flex gap-2"><button onClick={()=>setTab('products')} className={`px-4 py-2.5 rounded-xl text-sm font-bold ${tab==='products'?'bg-indigo-600 text-white':'bg-white border text-gray-600'}`}><Package size={16} className="inline mr-2"/>Collections & products</button><button onClick={()=>setTab('orders')} className={`px-4 py-2.5 rounded-xl text-sm font-bold ${tab==='orders'?'bg-indigo-600 text-white':'bg-white border text-gray-600'}`}><ClipboardCheck size={16} className="inline mr-2"/>Orders & collection ({orders.length})</button><Link to="/verify-receipt" className="ml-auto px-3 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold">Verify receipt</Link><button onClick={()=>void load()} className="p-2.5 rounded-xl bg-white border"><RefreshCw size={17}/></button></div>

    {tab==='products'?<div className="grid xl:grid-cols-[330px_1fr] gap-6 items-start">
      <div className="space-y-5">
        <section className="bg-white border rounded-2xl p-5 shadow-sm"><h2 className="font-bold text-lg">Create collection</h2><p className="text-sm text-gray-500 mt-1">Examples: Uniforms, Socks, Textbooks, Stationery.</p><input value={categoryName} onChange={e=>setCategoryName(e.target.value)} placeholder="Collection name" className="mt-4 w-full border rounded-xl px-3 py-2.5"/><textarea value={categoryDescription} onChange={e=>setCategoryDescription(e.target.value)} placeholder="Short description" rows={2} className="mt-2 w-full border rounded-xl px-3 py-2.5"/><button onClick={()=>void createCategory()} disabled={saving||!categoryName.trim()} className="mt-3 w-full rounded-xl bg-slate-900 text-white py-2.5 font-bold disabled:opacity-50"><Plus size={16} className="inline mr-1"/>Create collection</button></section>
        <section className="bg-white border rounded-2xl p-5 shadow-sm space-y-3"><h2 className="font-bold text-lg">Add store item</h2><input value={name} onChange={e=>setName(e.target.value)} placeholder="Item name (e.g. School socks)" className="w-full border rounded-xl px-3 py-2.5"/><select value={categoryId} onChange={e=>setCategoryId(e.target.value)} className="w-full border rounded-xl px-3 py-2.5"><option value="">Choose collection</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3} placeholder="Item description" className="w-full border rounded-xl px-3 py-2.5"/><div className="grid grid-cols-2 gap-2"><label className="text-xs text-gray-500">Initial stock<input type="number" min="0" value={stock} onChange={e=>setStock(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5 text-sm"/></label><label className="text-xs text-gray-500">Unit<input value={unit} onChange={e=>setUnit(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5 text-sm"/></label></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={trackInventory} onChange={e=>setTrackInventory(e.target.checked)}/>Track physical stock</label><label className="block text-sm"><span className="font-semibold flex items-center gap-2 mb-2"><ImagePlus size={16}/>Product image</span><input type="file" accept="image/*" onChange={e=>setImageFile(e.target.files?.[0]||null)} className="w-full text-sm"/><span className="text-xs text-gray-500">Images upload to the branch's School Store storage folder.</span></label><div><p className="font-semibold text-sm mb-2">Class prices (₦)</p><div className="flex gap-2 mb-3"><input type="number" min="0" step="1" value={bulkPrice} onChange={e=>setBulkPrice(e.target.value)} placeholder="Same price for all classes" className="min-w-0 flex-1 border rounded-lg px-3 py-2 text-sm"/><button type="button" onClick={()=>{if(bulkPrice.trim()==='')return;setClassPrices(Object.fromEntries(classes.map(c=>[c.id,bulkPrice])));}} className="px-3 py-2 rounded-lg bg-slate-100 text-xs font-bold">Apply to all</button></div><div className="space-y-2 max-h-56 overflow-auto pr-1">{classes.map(c=><label key={c.id} className="grid grid-cols-[1fr_120px] gap-2 items-center text-sm"><span>{c.name}</span><input type="number" min="0" step="1" value={classPrices[c.id]||''} onChange={e=>setClassPrices(prev=>({...prev,[c.id]:e.target.value}))} placeholder="Price" className="border rounded-lg px-2 py-2 text-right"/></label>)}</div></div><button onClick={()=>void createProduct()} disabled={saving||!name.trim()||!categoryId} className="w-full rounded-xl bg-indigo-600 text-white py-3 font-bold disabled:opacity-50">{saving?'Saving...':'Publish store item'}</button></section>
      </div>
      <section className="bg-white border rounded-2xl p-5 shadow-sm"><div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between"><div><h2 className="font-bold text-lg">Published items</h2><p className="text-sm text-gray-500">Products and reserved stock for this branch.</p></div><div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search items" className="border rounded-xl pl-9 pr-3 py-2"/></div></div><div className="mt-4 divide-y">{visibleProducts.map(p=><div key={p.id} className="py-4 flex flex-col sm:flex-row sm:items-center gap-3"><div className="w-16 h-16 rounded-xl bg-slate-100 overflow-hidden shrink-0">{p.image_url?<img src={p.image_url} alt="" className="w-full h-full object-cover"/>:<Package className="m-auto mt-5 text-indigo-300"/>}</div><div className="flex-1 min-w-0"><p className="font-bold">{p.name}</p><p className="text-xs text-gray-500">{p.category?.name||'Uncategorised'} · {(p.prices||[]).filter(x=>x.is_available).length} class(es) priced</p><p className="text-xs text-gray-500 mt-1">{p.description||'No description'}</p><p className="text-xs text-indigo-700 mt-1">{(p.prices||[]).filter(x=>x.is_available).map(x=>{const cls=classes.find(c=>c.id===x.class_id);return cls?cls.name+': '+money(Number(x.price)):null;}).filter(Boolean).join(' · ')}</p></div><div className="sm:text-right"><p className="font-bold">{p.track_inventory?Math.max(0,p.stock_on_hand-p.stock_reserved):'Not tracked'} <span className="text-xs text-gray-500 font-normal">available</span></p><p className="text-xs text-gray-500">{p.stock_reserved} reserved · {p.stock_on_hand} total</p>{p.track_inventory&&<button onClick={()=>void restock(p)} className="mt-2 px-3 py-1.5 rounded-lg border text-xs font-semibold hover:bg-slate-50"><Plus size={13} className="inline mr-1"/>Restock</button>}</div></div>)}{visibleProducts.length===0&&<p className="text-center py-10 text-gray-500">No products yet. Create a collection and publish your first item.</p>}</div></section>
    </div>:<section className="space-y-4">{orders.length===0?<div className="bg-white border rounded-2xl p-10 text-center text-gray-500">No store orders have been placed for this branch.</div>:orders.map(order=><article key={order.id} className="bg-white border rounded-2xl p-5 shadow-sm"><div className="flex flex-col sm:flex-row sm:justify-between gap-2"><div><p className="font-extrabold">{order.order_number}</p><p className="text-sm text-gray-500">{order.student?.first_name} {order.student?.last_name} · {order.student?.student_id}</p><p className="text-xs text-gray-400">{new Date(order.created_at).toLocaleString()}</p></div><div className="sm:text-right"><span className="inline-block px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold">{order.status.replaceAll('_',' ')}</span><p className="font-extrabold mt-2">{money(order.subtotal)} · paid {money(order.amount_paid)}</p></div></div><div className="mt-4 divide-y">{(order.items||[]).map(item=>{const remaining=item.quantity-item.quantity_collected;return <div key={item.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2"><div className="flex-1"><p className="font-semibold text-sm">{item.product_name}</p><p className="text-xs text-gray-500">{item.quantity_collected}/{item.quantity} collected · {money(item.unit_price)} each</p></div>{remaining>0&&<button onClick={()=>void collect(item.id,remaining)} disabled={!['paid','partially_collected'].includes(order.status)} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-bold disabled:opacity-40"><CheckCircle2 size={15} className="inline mr-1"/>Record collection ({remaining})</button>}</div>})}</div></article>)}</section>}
  </div>;
};

export default StoreManagement;
