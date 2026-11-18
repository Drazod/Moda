import React from "react";
import { NavLink } from "react-router-dom";
import { FiHome, FiUser, FiSettings, FiFileText } from "react-icons/fi";

const links = [
  { to: '/home', label: 'Home', Icon: FiHome, color: '#54766b' },
  { to: '/profile', label: 'Profile', Icon: FiUser, color: '#687ba3' },
  { to: '/setting', label: 'Setting', Icon: FiSettings, color: '#947044' },
  { to: '/transactions', label: 'Transaction', Icon: FiFileText, color: '#8772a5' },
];
export default function Sidebar() {
  return <aside className="account-rail" aria-label="Account navigation">
    <NavLink to="/" aria-label="MODA" title="MODA" className="account-brand font-dancing">MODA</NavLink>
    <nav aria-label="Account pages">
      {links.map(({to, label, Icon, color}) => <NavLink key={to} to={to} title={label} aria-label={label}
        style={{ color }} className={({isActive}) => `account-rail-link ${isActive ? 'is-active' : ''}`}>
        <Icon size={30} aria-hidden="true" />
      </NavLink>)}
    </nav>
  </aside>;
}
