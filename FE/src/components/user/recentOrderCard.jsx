import React from "react";

export default function RecentOrdersCard({ orders = [] }) {
  return (
    <section className="z-10 flex flex-col min-w-0 min-h-0">
      <div className="flex items-center justify-between px-2 mb-2">
        <h3 className="text-lg font-normal">RECENTLY ORDER STATUS</h3>
        <a href="/transactions" className="text-sm font-medium underline text-[#514787]">Show Full</a>
      </div>
      <div className="rounded-2xl shadow bg-[#BFAF92] flex-1 min-h-0 overflow-hidden flex flex-col">
        <div className="dashboard-scroll flex-1 min-h-0">
          <table className="w-full text-base text-[#1D1A05] text-left border-separate border-spacing-0 table-fixed">
            <colgroup><col className="w-[24%]"/><col className="w-[27%]"/><col className="w-[49%]"/></colgroup>
            <thead className="sticky top-0 z-10"><tr>{['Order Id', 'Date', 'Price'].map(label => <th key={label} className="bg-[#a99a80] text-[#23211a] py-3 px-4 border-b border-[#e6dac4]">{label}</th>)}</tr></thead>
            <tbody>{orders.map(order => <tr key={order.id} className="[&:last-child>td]:border-b-0">
              <td className="py-3 px-4 border-b border-white/40"><a href="/transactions" className="underline text-[#514787]">{order.id}</a></td>
              <td className="py-3 px-4 border-b border-white/40 font-bold whitespace-nowrap">{order.date}</td>
              <td className="py-3 px-4 border-b border-white/40 font-bold whitespace-nowrap">{order.price}</td>
            </tr>)}</tbody>
          </table>
          {!orders.length && <p className="p-4">No orders yet.</p>}
        </div>
      </div>
    </section>
  );
}
