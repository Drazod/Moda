

import React, { useEffect, useState } from "react";
import { io } from "socket.io-client";
import axiosInstance from '../../configs/axiosInstance';

const API_URL = "/notice"; // Relative to axiosInstance baseURL
import { SOCKET_URL } from '../../configs/apiBaseUrl';
// Previous Railway configuration (retained for reference):
// const SOCKET_URL = import.meta.env.DEV
//     ? window.location.origin
//     : "https://moda-production.up.railway.app";

const NotificationCard = ({ userId, page }) => {
    const [notices, setNotices] = useState([]);

    useEffect(() => {
        if (!userId) return;
        const params = {};
        if (userId) params.userId = userId;
        if (page) params.page = page;
        let active = true;
        const refresh = () => axiosInstance
            .get(API_URL, { params })
            .then((res) => { if (active) setNotices(Array.isArray(res.data) ? res.data : (res.data.notices || [])); })
            .catch(() => {});

        refresh();
        const timer = window.setInterval(() => { if (!document.hidden) refresh(); }, 5000);
        const socket = io(SOCKET_URL, {
            query: { userId },
            auth: { token: localStorage.getItem("auth_token") },
            transports: ["websocket"],
        });
        socket.on("new-notice", (notice) => {
            // A user-specific notice must match both the recipient and this page.
            const isForUser = !notice.userId || String(notice.userId) === String(userId);
            const isForPage = Array.isArray(notice.pages) && notice.pages.includes(page);
            if (isForUser && isForPage) {
                setNotices((prev) => [notice, ...prev.filter(item => item.id !== notice.id)]);
            }
        });

        socket.on("remove-notice", (noticeId) => {
            setNotices((prev) => prev.filter((n) => n.id !== noticeId));
        });
        return () => { active = false; window.clearInterval(timer); socket.disconnect(); };
    }, [userId, page]);

    return (
        <section className="notification-panel flex flex-col min-w-0 min-h-0 z-10">
            <h2 className="text-lg font-normal mb-2 px-2">NOTIFICATION</h2>
            <div className="dashboard-scroll flex-1 min-h-0 bg-[#BFAF92] rounded-2xl p-5 shadow-md space-y-6 text-base text-[#1D1A05]">
                {notices.length === 0 ? (
                    <div className="text-sm text-gray-500">No notifications yet.</div>
                ) : (
                    notices.map((notice, idx) => (
                        <React.Fragment key={notice.id}>
                            <div>
                                <p className="font-semibold">{notice.title}</p>
                                {notice.subtitle && (
                                    <p className="text-sm text-[#514787]">| {notice.subtitle}</p>
                                )}
                                <p className="mt-1 text-sm">
                                    <span dangerouslySetInnerHTML={{ __html: notice.content.replace(/ Order #\d+\.?$/, '').replace(/\s*Payment is due on receipt\./, '').replace('Your COD order was confirmed.', 'COD method order was confirmed.').replace('Your VNPay sandbox payment was confirmed.', 'VNPay payment was confirmed.') }} />
                                    {notice.transactionCode && <span className="text-[#696F8C] italic ml-2 break-all">(Transaction code: {notice.transactionCode})</span>}
                                    {notice.content.includes('Payment is due on receipt.') && <span className="text-[#696F8C] ml-2">(Payment is due on receipt.)</span>}
                                </p>
                                <p className="text-[#696F8C] text-xs">{notice.createdAt ? new Date(notice.createdAt).toLocaleString() : ""}</p>
                            </div>
                            {idx !== notices.length - 1 && <hr />}
                        </React.Fragment>
                    ))
                )}
            </div>
        </section>
    );
};

export default NotificationCard;
