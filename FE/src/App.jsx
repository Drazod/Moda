import ModAttachPage from './layouts/ModAttachPage';
import { io } from 'socket.io-client';
import { useAuth } from './context/AuthContext';
import { showCartNotice } from './context/CartContext';
import { SOCKET_URL } from './configs/apiBaseUrl';
import OtpVerificationPage from "./layouts/OtpVerificationPage";
import { Toaster } from "react-hot-toast";
import React from "react";
import { CartProvider } from "./context/CartContext";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import Welcome from "./layouts/welcomePage";
import Home from "./layouts/homePage";
import Store from "./layouts/storePage";
import FittingRoom from "./layouts/fittingRoom.jsx";
import Product from "./layouts/productPage";
import CartModal from "./layouts/cart";
import ProfilePage from "./layouts/profilePage";
import LogInPage from "./layouts/loginPage";
import Register from "./layouts/registerPage";
import Setting from "./layouts/settingPage";
import Transactions from "./layouts/transactionHistoryPage";
import ResetPasswordPage from "./layouts/ResetPasswordPage_new";
import FriendsPage from "./layouts/friendsPage";
import ChatPage from "./layouts/chatPage";

import ExplorePage from "./layouts/explorePage";

// C2C Marketplace
import MarketplacePage from "./layouts/c2c/MarketplacePage";
import ListingDetailPage from "./layouts/c2c/ListingDetailPage";
import MyTradesPage from "./layouts/c2c/MyTradesPage";
import TradeDetailPage from "./layouts/c2c/TradeDetailPage";
import EscrowManagePage from "./layouts/c2c/EscrowManagePage";
 
// import Settings from "./layouts/settingPage";
// dash's import
import DashLayout from "./layouts/dash/dashLayout";
import DashBoard_Main from "./layouts/dash/dashBoard";
import DashOM_Main from "./layouts/dash/dashOM.jsx"; 
import DashRfM_Main from "./layouts/dash/dashRfM.jsx";
import DashActLog_Main from "./layouts/dash/dashActLog.jsx";
import DashUM_Main from "./layouts/dash/dashUM.jsx";
import DashPdM_Main from "./layouts/dash/dashPdM.jsx";
import DashUptN_Main from "./layouts/dash/dashUptN.jsx";
import DashBrM_Main from "./layouts/dash/dashBrM.jsx";
import RequireAdmin from "./utils/RequireAdmin.jsx";
import RequireAuth from "./utils/RequireAuth";
import PublicOnly from "./utils/PublicOnly";
import usePresenceHeartbeat from '../src/hooks/usePresenceHeartbeat';
import AdminProfile from './layouts/dash/adminProfile.jsx';
import AdminSettings from './layouts/dash/adminSettings.jsx';
import CreateAdminAccount from './layouts/dash/createAdminAccount.jsx';
import PaymentFail from "./layouts/paymentfail.jsx";
import PaymentReturn from "./layouts/paymentreturn.jsx";
import PaymentSuccess from "./layouts/paymentsuccess.jsx";
function LegacyModAttachRoute({ destination }) {
  // Keep old bookmarks and chat links working, including friendId queries and anchors.
  const { pathname, search, hash } = useLocation();
  return <Navigate replace to={`${destination || `/modattach${pathname}`}${search}${hash}`} />;
}

const App = () => {
  usePresenceHeartbeat(20000);
  const { user } = useAuth();
  const { pathname } = useLocation();
  const isModAttach = pathname === "/feed" || pathname === "/modattach" || pathname.startsWith("/modattach/");
  React.useEffect(() => {
    const token = localStorage.getItem('auth_token');
    if (!user?.id || !token) return;

    const socket = io(SOCKET_URL, { auth: { token }, transports: ['websocket'] });
    const refresh = () => window.dispatchEvent(new Event('friendship-refresh'));
    const refreshFeed = () => window.dispatchEvent(new Event('style-feed-refresh'));
    socket.on('connect', () => { refresh(); refreshFeed(); });
    socket.on('new-post', refreshFeed);
    socket.on('friendship-changed', message => {
      showCartNotice({ name: 'Friends' }, message);
      refresh();
    });
    return () => socket.disconnect();
  }, [user?.id]);
  return (

  <CartProvider>
  <div className={isModAttach ? "modattach-scale" : undefined}>
  <Routes>
        <Route path="/" element={<Welcome/>}/>
        <Route path="/home" element={<Home/>}/>
        <Route path="/store" element={<Store/>}/>
        
        <Route path="/feed" element={<ExplorePage/>}/>
        <Route path="/explore" element={<LegacyModAttachRoute destination="/feed" />} />
        <Route path="/product" element={<Product/>}/>
        <Route path="/fitting-room" element={<FittingRoom/>}/>
        <Route path="/cart" element={<CartModal/>}/>
        <Route path="/payment-return" element={<PaymentReturn/>}/>
        <Route path="/payment-success" element={<PaymentSuccess/>}/>
        {/* <Route path="/payment-fail" element={<PaymentFail/>}/> */}
        <Route path="/payment-failed" element={<PaymentFail/>}/>
        <Route path="/login" element={
          <PublicOnly>
            <LogInPage />
          </PublicOnly>
        } />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-otp" element={<OtpVerificationPage />} />
        <Route path="/register" element={
          <PublicOnly>
            <Register />
          </PublicOnly>
        } />
        <Route path="/profile" element={
          <RequireAuth>
            <ProfilePage />
          </RequireAuth>
        } />
        <Route path="/setting" element={
          <RequireAuth>
            <Setting />
          </RequireAuth>
        } />
        <Route path="/transactions" element={
          <RequireAuth>
            <Transactions />
          </RequireAuth>
        } />
        <Route path="/modattach/friends" element={
          <RequireAuth>
            <FriendsPage />
          </RequireAuth>
        } />
        <Route path="/modattach/chat" element={
          <RequireAuth>
            <ChatPage />
          </RequireAuth>
        } />
        <Route path="/modattach" element={<ModAttachPage />} />
        <Route path="/friends" element={<LegacyModAttachRoute />} />
        <Route path="/chat" element={<LegacyModAttachRoute />} />
        <Route path="/my-trades" element={<LegacyModAttachRoute destination="/modattach/marketplace/my-trades" />} />
        <Route path="/modattach/my-trades" element={<LegacyModAttachRoute destination="/modattach/marketplace/my-trades" />} />
        <Route path="/marketplace/*" element={<LegacyModAttachRoute />} />
        {/* C2C Marketplace Routes */}
        <Route path="/modattach/marketplace" element={<MarketplacePage />} />
        <Route path="/modattach/marketplace/create" element={<RequireAuth><MarketplacePage createIntent /></RequireAuth>} />
        <Route path="/modattach/marketplace/listing/:listingId" element={<ListingDetailPage />} />
        <Route path="/modattach/marketplace/my-trades" element={
          <RequireAuth>
            <MyTradesPage />
          </RequireAuth>
        } />
        <Route path="/modattach/marketplace/trades/:tradeId" element={
          <RequireAuth>
            <TradeDetailPage />
          </RequireAuth>
        } />
        {/* dash's Route */}
        <Route path="/dash-board" element={
          <RequireAdmin>
            <DashLayout />

          </RequireAdmin>
        }>
          <Route index element={<DashBoard_Main />} />
          {/* Other routes for dash's properties*/}
          <Route path="order-manage" element={<DashOM_Main />} />
          <Route path="refund-manage" element={<DashRfM_Main />} />
          <Route path="escrow-manage" element={<EscrowManagePage />} />
          <Route path="activity-log" element={<DashActLog_Main />} />
          <Route path="users-manage" element={<DashUM_Main />} />
          <Route path="products-manage" element={<DashPdM_Main />} />
          <Route path="branch-manage" element={<DashBrM_Main />} />
          <Route path="update-notices" element={<DashUptN_Main />} />
          <Route path="profile" element={<AdminProfile />} />
          <Route path="settings" element={<AdminSettings />} />
          <Route path="create-admin" element={<CreateAdminAccount />} />
          {/* Admin pages */}

        </Route>
  </Routes>
  </div>
  {/* Toasts */}
        <Toaster
          position="top-right"
          toastOptions={{
            style: { fontSize: 14, zIndex: 999999 },
            duration: 2500,
          }}
        />
  </CartProvider>
  );
};

export default App;
