import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShoppingBag, ShoppingCart, PackageCheck, RefreshCw, Plus, Minus, Trash2, CreditCard, Clock3, CheckCircle2, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../config/supabase/client';

type Product = {
  id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  unit_label: string;
  stock_on_hand: number;
  stock_reserved: number;
  track_inventory: boolean;
  category?: { name: string } | null;
  class_prices?: { class_id: string; price: number; is_available: boolean }[];
};
type Order = {
  id: string;
  order_number: string;
  status: string;
  subtotal: number;
  amount_paid: number;
  created_at: string;
  items: { id: string; product_name: string; product_image_url: string | null; quantity: number; unit_price: number; quantity_collected: number }[];
};

const money = (value: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(value || 0);

const StudentStore: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [student, setStudent] = useState<{ id: string; class_id: string; branch_id: string } | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [checkingOut, setCheckingOut] = useState(false);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [tab, setTab] = useState<'shop' | 'orders'>('shop');

  const loadStore = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const { data: profile, error: profileError } = await supabase
        .from('students').select('id,class_id,branch_id')
        .eq('user_id', user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.id || !profile.class_id) {
        setStudent(null);
        setProducts([]);
        setOrders([]);
        return;
      }
      setStudent(profile);

      const [productResult, orderResult] = await Promise.all([
        supabase.from('store_products')
          .select('id,name,description,image_url,unit_label,stock_on_hand,stock_reserved,track_inventory,category:store_categories(name),class_prices:store_product_class_prices!inner(class_id,price,is_available)')
          .eq('is_active', true)
          .eq('class_prices.class_id', profile.class_id)
          .eq('class_prices.is_available', true)
          .order('name'),
        supabase.from('store_orders')
          .select('id,order_number,status,subtotal,amount_paid,created_at,items:store_order_items(id,product_name,product_image_url,quantity,unit_price,quantity_collected)')
          .eq('student_id', profile.id)
          .order('created_at', { ascending: false })
      ]);
      if (productResult.error) throw productResult.error;
      if (orderResult.error) throw orderResult.error;
      setProducts((productResult.data || []) as unknown as Product[]);
      setOrders((orderResult.data || []) as unknown as Order[]);
    } catch (error: any) {
      console.error('Store load error:', error);
      toast.error(error.message || 'Unable to load the school store');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => { void loadStore(); }, [loadStore]);

  const categories = useMemo(() => ['All', ...Array.from(new Set(products.map(p => p.category?.name || 'Other')))], [products]);
  const filteredProducts = useMemo(() => products.filter(p => {
    const matchesCategory = activeCategory === 'All' || (p.category?.name || 'Other') === activeCategory;
    const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase()) || (p.description || '').toLowerCase().includes(search.toLowerCase());
    return matchesCategory && matchesSearch;
  }), [products, activeCategory, search]);

  const cartItems = useMemo(() => products.filter(p => cart[p.id] > 0).map(p => ({
    product: p, quantity: cart[p.id], price: Number(p.class_prices?.[0]?.price || 0)
  })), [products, cart]);
  const total = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const setQuantity = (id: string, quantity: number) => setCart(previous => {
    const next = { ...previous };
    if (quantity <= 0) delete next[id]; else next[id] = quantity;
    return next;
  });

  const checkout = async () => {
    if (!cartItems.length) return;
    setCheckingOut(true);
    try {
      const { data, error } = await supabase.rpc('create_store_order', {
        p_items: cartItems.map(item => ({ product_id: item.product.id, quantity: item.quantity })),
        p_notes: null
      });
      if (error) throw error;
      setCart({});
      toast.success('Order created. The charge is now available in Pay Bill.');
      await loadStore();
      setTab('orders');
    } catch (error: any) {
      console.error('Store checkout error:', error);
      toast.error(error.message || 'Checkout could not be completed');
    } finally {
      setCheckingOut(false);
    }
  };

  const cancelOrder = async (orderId: string) => {
    if (!window.confirm('Cancel this unpaid store order?')) return;
    try {
      const { error } = await supabase.rpc('cancel_store_order', { p_order_id: orderId });
      if (error) throw error;
      toast.success('Order cancelled and reserved stock released');
      await loadStore();
    } catch (error: any) {
      toast.error(error.message || 'Unable to cancel order');
    }
  };

  if (loading) return <div className="min-h-[55vh] grid place-items-center"><RefreshCw className="animate-spin text-indigo-600" size={28} /></div>;
  if (!student) return <div className="max-w-3xl mx-auto p-8 bg-white rounded-2xl border text-center"><ShoppingBag className="mx-auto text-indigo-500 mb-3" size={40}/><h2 className="text-xl font-bold">Store unavailable</h2><p className="text-gray-500 mt-2">Your student profile needs an active class assignment before class-priced store items can be displayed.</p></div>;

  return (
    <div className="space-y-6 pb-10">
      <div className="rounded-3xl bg-gradient-to-r from-indigo-700 via-blue-700 to-cyan-600 text-white p-6 md:p-8 shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-5">
          <div><p className="text-indigo-100 text-sm font-semibold tracking-wide uppercase">Ebenezer International School</p><h1 className="text-3xl font-black mt-1">School Store</h1><p className="text-indigo-100 mt-2 max-w-xl">Shop approved school materials and uniforms priced for your class. Pay through your normal EIS Pay Bill account and collect from the store.</p></div>
          <div className="rounded-2xl bg-white/15 p-4 min-w-[150px]"><ShoppingCart size={24}/><p className="text-sm text-indigo-100 mt-2">Cart total</p><p className="text-2xl font-extrabold">{money(total)}</p><p className="text-xs text-indigo-100">{cartItems.reduce((n,i)=>n+i.quantity,0)} item(s)</p></div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setTab('shop')} className={`px-4 py-2.5 rounded-xl text-sm font-semibold ${tab === 'shop' ? 'bg-indigo-600 text-white' : 'bg-white border text-gray-600'}`}><ShoppingBag className="inline mr-2" size={16}/>Shop items</button>
        <button onClick={() => setTab('orders')} className={`px-4 py-2.5 rounded-xl text-sm font-semibold ${tab === 'orders' ? 'bg-indigo-600 text-white' : 'bg-white border text-gray-600'}`}><PackageCheck className="inline mr-2" size={16}/>My orders ({orders.length})</button>
        <button onClick={() => navigate('/student/paybill')} className="ml-auto px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold"><CreditCard className="inline mr-2" size={16}/>Pay Bill</button>
      </div>

      {tab === 'shop' ? (
        <div className="grid lg:grid-cols-[1fr_340px] gap-6 items-start">
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3"><div className="relative flex-1"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search school items..." className="w-full pl-10 pr-4 py-3 rounded-xl border bg-white outline-none focus:ring-2 focus:ring-indigo-200"/></div><button onClick={()=>void loadStore()} className="px-4 py-3 border rounded-xl bg-white text-gray-600"><RefreshCw size={17}/></button></div>
            <div className="flex gap-2 overflow-x-auto pb-1">{categories.map(category=><button key={category} onClick={()=>setActiveCategory(category)} className={`whitespace-nowrap px-4 py-2 rounded-full text-sm font-semibold ${activeCategory===category?'bg-indigo-600 text-white':'bg-white border text-gray-600'}`}>{category}</button>)}</div>
            {filteredProducts.length === 0 ? <div className="rounded-2xl border border-dashed bg-white p-10 text-center text-gray-500">No store items are currently available for your class.</div> :
              <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">{filteredProducts.map(product=>{
                const price=Number(product.class_prices?.[0]?.price||0);
                const available=product.track_inventory ? Math.max(0,product.stock_on_hand-product.stock_reserved) : 99;
                const qty=cart[product.id]||0;
                return <article key={product.id} className="bg-white rounded-2xl border overflow-hidden shadow-sm flex flex-col">
                  <div className="h-44 bg-slate-100">{product.image_url?<img src={product.image_url} alt={product.name} className="w-full h-full object-cover"/>:<div className="h-full grid place-items-center text-indigo-200"><ShoppingBag size={52}/></div>}</div>
                  <div className="p-4 flex-1 flex flex-col"><p className="text-xs text-indigo-600 font-bold uppercase">{product.category?.name||'School item'}</p><h3 className="font-bold text-gray-900 mt-1">{product.name}</h3><p className="text-sm text-gray-500 mt-1 line-clamp-2 flex-1">{product.description||'Approved school store item.'}</p><div className="flex items-center justify-between mt-4"><span className="text-lg font-extrabold text-gray-900">{money(price)}</span><span className="text-xs text-gray-500">{product.track_inventory?(`${available} available`):'Available'}</span></div>
                  <button disabled={available===0} onClick={()=>setQuantity(product.id,qty+1)} className="mt-3 w-full py-2.5 rounded-xl bg-indigo-600 text-white font-semibold text-sm disabled:bg-gray-300"><Plus size={16} className="inline mr-1"/>Add to cart</button></div>
                </article>;
              })}</div>}
          </section>
          <aside className="bg-white rounded-2xl border shadow-sm p-5 sticky top-4">
            <h2 className="font-bold text-lg flex items-center gap-2"><ShoppingCart size={20}/>Your cart</h2>
            {cartItems.length===0?<p className="text-sm text-gray-500 py-8 text-center">Your cart is empty. Add items to begin.</p>:<div className="space-y-4 mt-4">{cartItems.map(({product,quantity,price})=><div key={product.id} className="flex gap-3"><div className="w-14 h-14 rounded-xl bg-slate-100 overflow-hidden shrink-0">{product.image_url&&<img src={product.image_url} alt="" className="w-full h-full object-cover"/>}</div><div className="flex-1 min-w-0"><p className="font-semibold text-sm truncate">{product.name}</p><p className="text-xs text-gray-500">{money(price)} each</p><div className="flex items-center gap-2 mt-2"><button onClick={()=>setQuantity(product.id,quantity-1)} className="p-1 rounded border"><Minus size={13}/></button><span className="text-sm font-bold">{quantity}</span><button onClick={()=>setQuantity(product.id,quantity+1)} className="p-1 rounded border"><Plus size={13}/></button><button onClick={()=>setQuantity(product.id,0)} className="ml-auto text-red-500"><Trash2 size={15}/></button></div></div><p className="font-bold text-sm">{money(price*quantity)}</p></div>)}
              <div className="border-t pt-4 flex justify-between font-extrabold"><span>Total</span><span>{money(total)}</span></div>
              <button onClick={()=>void checkout()} disabled={checkingOut||total<=0} className="w-full rounded-xl py-3 bg-emerald-600 text-white font-bold disabled:opacity-50">{checkingOut?'Creating order...':'Continue to checkout'}</button>
              <p className="text-xs text-gray-500">Checkout adds a store charge to your EIS Pay Bill. Items are reserved until payment and released only after verification.</p>
            </div>}
          </aside>
        </div>
      ) : (
        <section className="space-y-4">
          {orders.length===0?<div className="bg-white border rounded-2xl p-10 text-center text-gray-500">You have not placed any store orders yet.</div>:orders.map(order=><article key={order.id} className="bg-white border rounded-2xl p-5 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"><div><p className="font-extrabold">{order.order_number}</p><p className="text-xs text-gray-500 mt-1">{new Date(order.created_at).toLocaleString()}</p></div><div className="flex items-center gap-3"><span className="px-3 py-1.5 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold">{order.status.replaceAll('_',' ')}</span><strong>{money(order.subtotal)}</strong></div></div>
            <div className="mt-4 divide-y">{(order.items||[]).map(item=><div key={item.id} className="py-3 flex items-center gap-3"><div className="w-10 h-10 rounded-lg bg-slate-100 overflow-hidden">{item.product_image_url&&<img src={item.product_image_url} alt="" className="w-full h-full object-cover"/>}</div><div className="flex-1"><p className="text-sm font-semibold">{item.product_name}</p><p className="text-xs text-gray-500">{item.quantity_collected} of {item.quantity} collected</p></div><p className="text-sm font-semibold">{money(Number(item.unit_price)*item.quantity)}</p></div>)}</div>
            <div className="mt-4 flex flex-wrap gap-2">{order.status==='awaiting_payment'&&<><button onClick={()=>navigate('/student/paybill')} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold"><CreditCard size={15} className="inline mr-1"/>Pay this order</button><button onClick={()=>void cancelOrder(order.id)} className="px-4 py-2 rounded-lg border text-red-600 text-sm">Cancel unpaid order</button></>}{['partially_paid','paid','partially_collected'].includes(order.status)&&<button onClick={()=>navigate('/student/paybill')} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold">View Pay Bill</button>}</div>
          </article>)}
        </section>
      )}
      <div className="flex items-start gap-3 rounded-xl bg-blue-50 border border-blue-100 p-4 text-sm text-blue-900"><Clock3 size={18} className="shrink-0 mt-0.5"/><p>After payment is confirmed in the school payment system, take your receipt/order number to the storekeeper. Items can be collected in parts; your collection history will update here.</p></div>
    </div>
  );
};

export default StudentStore;
