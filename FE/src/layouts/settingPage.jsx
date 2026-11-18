import React, { useState } from 'react';
import { FiSettings, FiUser, FiLock, FiGlobe, FiHelpCircle } from 'react-icons/fi';
import InformationForm from '../components/user/setting/information';
import PrivacyForm from '../components/user/setting/privacy';
import Support from '../components/user/setting/support';
import RegionalSettings from '../components/user/setting/regional';
import Sidebar from '../components/user/sidebar';
import '../index.css';

const tabs = [
  ['Profile', 'Account Details', FiUser, '#687ba3'],
  ['Privacy', 'Privacy', FiLock, '#947044'],
  ['Language', 'Language & Regional', FiGlobe, '#54766b'],
  ['Support', 'Support', FiHelpCircle, '#8772a5'],
];

export default function Settings() {
  const [activeTab, setActiveTab] = useState('Profile');
  return (
    <div className="account-shell settings-page relative-container noise-overlay font-Jsans">
      <Sidebar />
      <main className="settings-card">
        <aside className="settings-navigation">
          <h1><FiSettings size={56} color="#947044" />Setting</h1>
          <nav aria-label="Settings sections">
            {tabs.map(([key, label, Icon, color]) => (
              <button key={key} type="button" aria-current={activeTab === key ? 'page' : undefined}
                className={activeTab === key ? 'active' : ''} onClick={() => setActiveTab(key)}>
                <Icon size={26} color={color} /><span>{label}</span>
              </button>
            ))}
          </nav>
        </aside>
        <section className="settings-content" aria-label={tabs.find(([key]) => key === activeTab)[1]}>
          {activeTab === 'Profile' && <InformationForm />}
          {activeTab === 'Privacy' && <PrivacyForm />}
          {activeTab === 'Language' && <RegionalSettings />}
          {activeTab === 'Support' && <Support />}
        </section>
      </main>
    </div>
  );
}
