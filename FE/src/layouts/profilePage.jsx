import React, { useEffect, useState } from "react";
import { FiMail, FiMapPin, FiPhone } from "react-icons/fi";
import { BiLogOutCircle } from "react-icons/bi";
import Sidebar from "../components/user/sidebar";
import "../index.css";
import { useAuth } from "../context/AuthContext";
import NotificationCard from "../components/user/notificationCard";
import RecentOrdersCard from "../components/user/recentOrderCard";
import OrderStatusCard from "../components/user/orderStatusCard";
import axiosInstance from '../configs/axiosInstance';
import { useNavigate } from "react-router-dom";

export default function ProfilePage() {
  const { user, logout } = useAuth();
  const [profile, setProfile] = useState(user);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [transactions, setTransactions] = useState([]);
  useEffect(() => {
    const fetchTransactions = async () => {
      try {
        const res = await axiosInstance.get('/user/transactions');
        if (Array.isArray(res.data?.transactions)) {
          setTransactions(res.data.transactions);
        }
      } catch (error) {
        console.error("Failed to fetch transactions:", error);
      }
    };
    fetchTransactions();
  }, [retry]);
  const navigate = useNavigate();
  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        const { data } = await axiosInstance.get("/user/profile");
        // accept several response shapes: {success,data}, {user}, or the user itself
        const u = data?.data ?? data?.user ?? data;
        setProfile(u);
        setLoadError(false);
      } catch (error) {
        setLoadError(true);
        console.error("Failed to fetch users:", error);
      }
    };
    fetchData();
    const timer = window.setInterval(() => { if (!document.hidden) fetchData(); }, 5000);
    return () => window.clearInterval(timer);
  }, [retry]);
  const points = Math.max(0, profile?.points || 0);
  // Legacy tiers used 100 / 500 / 1000 Points for Bronze / Silver / Gold.
  // Current tiers use the balance below; this does not change checkout redemption limits.
  const tier = points >= 10000000 ? {name:'Diamond',floor:10000000,next:null}
    : points >= 5000000 ? {name:'Gold',floor:5000000,next:10000000,nextName:'Diamond'}
    : points >= 1000000 ? {name:'Silver',floor:1000000,next:5000000,nextName:'Gold'}
    : points >= 100000 ? {name:'Bronze',floor:100000,next:1000000,nextName:'Silver'}
    : {name:'Basic',floor:0,next:100000,nextName:'Bronze'};
  const memberColor = {Basic:'#73766b',Bronze:'#87664b',Silver:'#626e7d',Gold:'#88703f',Diamond:'#677e89'}[tier.name];
  const progress = tier.next ? (points - tier.floor) / (tier.next - tier.floor) * 100 : 100;
  return (
  <div className="account-shell profile-page relative-container noise-overlay font-Jsans order-text-scale">
    {/* Sidebar */}
    <Sidebar />
    <div className="profile-dashboard">
      {/* Main Content */}
      <div className="profile-top-grid">
        {/* Profile Card */}
        <section className="profile-card z-10 bg-[#BFAF92] rounded-2xl shadow flex flex-col justify-between min-h-0">
          <div className="profile-card-body dashboard-scroll">
            {loadError && <p role="status" className="profile-load-warning">Profile could not be refreshed. Showing saved information. <button type="button" onClick={() => setRetry(value => value + 1)} className="underline">Retry</button></p>}
            <div className="flex items-center">
              <img
                src={profile?.avatar?.url || "https://via.placeholder.com/120"}
                alt="Avatar"
                className="rounded-full border w-20 h-20 mr-4 object-cover"
              />
              <div>
                <h2 className="text-2xl font-semibold">{profile?.name || "Guest"}</h2>
              </div>
            </div>
            <div className="mt-4 text-[#1D1A05] flex justify-between">
              <p>Loyalty Points: <strong>{points}</strong></p>
              <p className="text-base" style={{ color: memberColor }}>
                {tier.name} Member
              </p>
            </div>
            <div className="mt-4 w-full bg-[#F2F2F2] rounded-full h-2.5">
              <div
                role="progressbar" aria-label={`${tier.name} membership progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}
                style={{ width: `${progress}%`, backgroundColor: memberColor }}
                className="h-2.5 rounded-full"
              >
              </div>
            </div>
            <div className="mt-2 text-base text-right" style={{ color: memberColor }}>
              {tier.next ? `${points} / ${tier.next} points to ${tier.nextName} (${tier.next - points} remaining)` : 'Diamond Member — highest tier reached'}
            </div>
            <div className="mt-6 space-y-6">
              <h3 className="font-semibold text-2xl">Profile</h3>
              <p className="flex items-start gap-3"><FiMail aria-hidden="true" className="shrink-0 mt-1 text-[#626e7d]"/><span className="sr-only">Email:</span><span>{profile?.email || "No email provided"}</span></p>
              <p className="flex items-start gap-3"><FiMapPin aria-hidden="true" className="shrink-0 mt-1 text-[#626e7d]"/><span className="sr-only">Address:</span><span>{profile?.address || "No address provided"}</span></p>
              <p className="flex items-start gap-3"><FiPhone aria-hidden="true" className="shrink-0 mt-1 text-[#626e7d]"/><span className="sr-only">Phone:</span><span>{profile?.phone || "No phone number"}</span></p>
            </div>
          </div>

          {/* Log out button at the bottom */}
          <button
            onClick={handleLogout}
            className="bg-[#7e3d3d] text-[#FFFFFF] font-medium text-2xl py-2 pl-6 rounded-b-2xl hover:bg-[#683030] w-full h-14 flex items-center"
          >
            <BiLogOutCircle className="mr-2" /> Log Out
          </button>
        </section>
        <NotificationCard userId={profile?.id} page="profile" />
      </div>
      <div className="profile-bottom-grid">
        <RecentOrdersCard
          orders={transactions.map(tx => ({
            id: tx.orderId,
            date: (typeof tx.date === 'string' && tx.date.includes(',')) ? tx.date.split(',')[1].trim() : tx.date,
            price: tx.price,
          }))}
        />

        <OrderStatusCard
          items={transactions.flatMap(tx => 
            (tx.items || []).map(item => ({
              id: tx.orderId,
              transactionDetailId: item.transactionDetailId,
              item: `${item.clothesName} (${item.size})`,
              date: (typeof tx.date === 'string' && tx.date.includes(',')) ? tx.date.split(',')[1].trim() : tx.date,
              price: item.unitPrice,
              status: item.deliveryStatus || item.state || 'unknown',
              paymentStatus: item.paymentStatusLabel,
              pickupDeadline: item.pickupDeadline,
              completionDescription:item.completionDescription,
              quantity: item.originalQuantity,
            }))
          )}
        />
      </div>
    </div>
  </div>
  );
}