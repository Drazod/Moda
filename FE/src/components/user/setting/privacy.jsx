import React, { useState } from "react";
import axiosInstance from  "../../../configs/axiosInstance";
import { useAuth } from "../../../context/AuthContext";

export default function PrivacyForm() {
  const { loading: authLoading, logout } = useAuth(); // wait until token is ready (optional)
  const [formData, setFormData] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);

  const canSubmit = !saving && Object.values(formData).every(value => value.trim());

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((s) => ({ ...s, [name]: value }));
    setError(null);
    setOk(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setError(null);
    setOk(null);

    const { currentPassword, newPassword, confirmPassword } = formData;

    // Client-side validation
    if (!currentPassword || !newPassword || !confirmPassword) {
      setError("Please fill in all fields.");
      return;
    }
    // Enforce strong password: at least 8 chars, 1 uppercase, 1 lowercase, 1 number
    const strongPassword = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z\d@$!%*?&]{8,}$/;
    if (!strongPassword.test(newPassword)) {
      setError("New password must be at least 8 characters, include uppercase, lowercase, and a number.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("New password must be different from current password.");
      return;
    }

    setSaving(true);
    try {
      // Use BE-required keys: oldPassword, newPassword
      await axiosInstance.put("/auth/changePass", {
        oldPassword: currentPassword,
        newPassword,
      });

      setOk("Password updated successfully. You will be logged out.");
      setFormData({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setTimeout(() => {
        logout();
      }, 1500);
    } catch (err) {
      // Nice error message
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        "Failed to update password.";
      setError(msg);

      // 🛈 If your API uses two routes with a member ID, switch to this pattern:
      //
      // const me = await axiosInstance.get('/user/profile');
      // const id = me.data?.data?.id || me.data?.user?.id || me.data?.id;
      // await axiosInstance.post(`/api/members/${id}/verify-password`, { currentPassword });
      // await axiosInstance.put(`/api/members/${id}/update-password`, { newPassword });
      // setOk('Password updated successfully.');
    } finally {
      setSaving(false);
    }
  };

  if (authLoading) return <div>Loading...</div>;

  return (
    <div className="settings-panel">
      <h2 className="text-3xl font-semibold mb-8">Change Password</h2>

      <form onSubmit={handleSubmit} className="space-y-6">
        {error && <div className="text-red-600 text-sm">{error}</div>}
        {ok && <div className="text-green-600 text-sm">{ok}</div>}

        <div>
          <label htmlFor="settings-currentPassword" className="block text-black font-bold">Current Password</label>
          <input
            type="password"
            id="settings-currentPassword"
            required
            name="currentPassword"
            value={formData.currentPassword}
            onChange={handleInputChange}
            autoComplete="current-password"
            className="w-2/3 bg-transparent border-b border-gray-400 focus:outline-none p-2 text-black"
          />
        </div>

        <div>
          <label htmlFor="settings-newPassword" className="block text-black font-bold">New Password</label>
          <input
            type="password"
            id="settings-newPassword"
            required
            name="newPassword"
            value={formData.newPassword}
            onChange={handleInputChange}
            autoComplete="new-password"
            className="w-2/3 bg-transparent border-b border-gray-400 focus:outline-none p-2 text-black"
          />
        </div>

        <div>
          <label htmlFor="settings-confirmPassword" className="block text-black font-bold">Confirm Password</label>
          <input
            type="password"
            id="settings-confirmPassword"
            required
            name="confirmPassword"
            value={formData.confirmPassword}
            onChange={handleInputChange}
            autoComplete="new-password"
            className="w-2/3 bg-transparent border-b border-gray-400 focus:outline-none p-2 text-black"
          />
        </div>

        <div className="flex">
          <button
            type="submit"
            disabled={!canSubmit}
            className="settings-save mt-10"
          >
            {saving ? "Updating..." : "Change Password"}
          </button>
        </div>
      </form>
    </div>
  );
}
