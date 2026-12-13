import React from "react";
import { NavLink } from "react-router-dom";
import { FiHome, FiUser, FiSettings, FiFileText, FiMessageCircle, FiGrid } from "react-icons/fi";

const links = [
  { to: '/home', label: 'Home', Icon: FiHome, color: '#54766b' },
  { to: '/profile', label: 'Profile', Icon: FiUser, color: '#687ba3' },
  { to: '/setting', label: 'Setting', Icon: FiSettings, color: '#947044' },
  { to: '/transactions', label: 'Transaction', Icon: FiFileText, color: '#8772a5' },
];
const socialLinks = [
  { to: '/chat', label: 'Chat', Icon: FiMessageCircle, color: '#54766b' },
  { to: '/modattach', label: 'ModAttach', Icon: FiGrid, color: '#8772a5' },
];

const railLink = ({ to, label, Icon, color }) => (
  <NavLink key={to} to={to} title={label} aria-label={label} style={{ color }}
    className={({ isActive }) => `account-rail-link ${isActive ? 'is-active' : ''}`}>
    <Icon size={30} aria-hidden="true" />
  </NavLink>
);

export default function Sidebar({ showSocialLinks = false }) {
  return <aside className={`account-rail ${showSocialLinks ? "account-rail-with-social" : ""}`} aria-label="Account navigation">
    <NavLink to="/" aria-label="Moda" title="Moda" className={`account-brand ${showSocialLinks ? 'moda-wordmark' : 'font-dancing'}`}>
      {showSocialLinks ? 'Moda' : 'MODA'}
    </NavLink>
    <nav aria-label="Account pages">
      {links.map(railLink)}
      {showSocialLinks && (
        <div role="group" aria-label="Social pages" className="account-rail-social">
          {socialLinks.map(railLink)}
        </div>
      )}
    </nav>
  </aside>;
}
