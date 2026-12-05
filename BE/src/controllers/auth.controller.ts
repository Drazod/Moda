

import { NextFunction, Request, Response } from "express";
import { prisma } from "..";
import jwt from "jsonwebtoken";
import { hashSync, compareSync } from "bcryptjs";
import { JWT_SECRET } from "../configs";
import { toPublicUser } from "../utils/publicUser";
import { profilePatch } from "../utils/profilePatch";
import { randomInt } from "node:crypto";

export const Register = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { password, name, phone, address } = req.body;
        const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';

        if (!email || !email.includes('@') || typeof password !== 'string' || typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({ message: "All fields are required" });
        }
        if (password.length < 6) {
            return res.status(400).json({ message: "Password must be at least 6 characters" });
        }
        let user = await prisma.user.findFirst({
            where: {
                email: email,
            },
        });

        if (user) {
    // Legacy reactivation is intentionally retired: only OTP verification may unlock this account.
    if (!user.isVerified) {
                return res.status(409).json({ code: 'EMAIL_VERIFICATION_REQUIRED', email: user.email,
                    message: 'This account is awaiting verification. Verify your email or request a new code.' });
            }
            // If user is active, block registration
            return res.status(400).json({ message: "User already exists" });
        }

        // Generate 6-digit OTP
        const otp = randomInt(100000, 1000000).toString();
        const otpExpiry = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes from now

        user = await prisma.user.create({
            data: {
                name,
                email,
                password: hashSync(password, 10),
                phone: typeof phone === 'string' ? phone.trim() : 'N/A',
                address: typeof address === 'string' && address.trim() ? address.trim() : 'N/A',
                otpCode: otp,
                otpExpiry: otpExpiry,
                isVerified: false // or your own state field
            },
        });

        // Send OTP email
        const { sendOtpEmail } = await import('../utils/email');
        try { await sendOtpEmail(email, otp); }
        catch { return res.status(503).json({code:'EMAIL_VERIFICATION_REQUIRED',email,deliveryFailed:true,message:'Account created, but verification email could not be delivered. Request a new code.'}); }

        res.status(201).json({ message: "User registered. Please check your email for the OTP code." });
    } catch (error) {
        res.status(500).json({ message: "Internal server error" });
    }
}
// OTP verification endpoint
export const verifyOtp = async (req: Request, res: Response) => {
    try {
        const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const { otp } = req.body;
        if (!email || typeof otp !== 'string' || !/^\d{6}$/.test(otp)) {
            return res.status(400).json({ message: "Email and OTP are required" });
        }
        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) {
            return res.status(400).json({ message: "User not found" });
        }
        if (user.isVerified) {
            return res.status(400).json({ message: "User already verified" });
        }
        if (!user.otpCode || !user.otpExpiry) {
            return res.status(400).json({ message: "No OTP found. Please register again." });
        }
        if (user.otpCode !== otp) {
            return res.status(400).json({ message: "Invalid OTP" });
        }
        if (user.otpExpiry < new Date()) {
            return res.status(400).json({ message: "OTP expired" });
        }
        const verified = await prisma.user.updateMany({
            where: {id: user.id, isVerified: false, otpCode: otp, otpExpiry: {gt: new Date()}},
            data: {isVerified: true, otpCode: null, otpExpiry: null}
        });
        if (verified.count !== 1) return res.status(400).json({message: 'This code has expired or already been used'});
        const updatedUser = await prisma.user.findUnique({where: {id: user.id}});

        // Generate JWT token after successful verification
        if (!JWT_SECRET) {
            return res.status(500).json({ message: "JWT secret is not defined" });
        }
        const token = jwt.sign(
            {
                id: updatedUser!.id,
                email: updatedUser!.email,
            },
            JWT_SECRET,
            { expiresIn: "1h" }
        );
    return res.status(200).json({ user: toPublicUser(updatedUser), token });
    } catch (error) {
        res.status(500).json({ message: "Internal server error" });
    }
};
export const Login = async (req: Request, res: Response) => {
  try {
    const { password } = req.body;
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email || typeof password !== 'string' || !password) return res.status(400).json({message: 'Email and password are required'});

    let user = await prisma.user.findFirst({
      where: {
        email: email,
      },
    });
    if (!user) {
      return res.status(400).json({ message: "Email not found" });
    }
    if (!compareSync(password, user.password)) {
      return res.status(400).json({ message: "Password is incorrect" });
    }
    
    if (!user.isVerified) return res.status(403).json({ code: 'EMAIL_VERIFICATION_REQUIRED', email: user.email,
      message: 'Verify your email before signing in.' });
    if (!JWT_SECRET) {
      return res.status(500).json({ message: "JWT secret is not defined" });
    }

    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
      },
      JWT_SECRET,
      { expiresIn: "1h" }
    );

    res.status(200).json({ user: toPublicUser(user), token });
  } catch (error) {
    res.status(500).json({ message: "Internal server error" });
  }
};

export const changePassword = async (req: Request, res: Response) => {
    try {
        if (!req.user) {
            return res.status(401).json({ message: "User not authenticated" });
        }
        const { oldPassword, newPassword } = req.body;
        // Enforce strong password: at least 8 chars, 1 uppercase, 1 lowercase, 1 number
        const strongPassword = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z\d@$!%*?&]{8,}$/;
        if (!strongPassword.test(newPassword)) {
            return res.status(400).json({ message: "New password must be at least 8 characters, include uppercase, lowercase, and a number." });
        }
        const user = await prisma.user.findUnique({
            where: {
                id: req.user.id
            }
        });
        if (!user) {
            return res.status(400).json({ message: "User not found" });
        }
        if (!compareSync(oldPassword, user.password)) {
            return res.status(400).json({ message: "Old password is incorrect" });
        }

        // Store original password for rollback
        const originalPassword = user.password;
        
        // Generate rollback token (valid for 24 hours)
        const rollbackToken = require('crypto').randomBytes(32).toString('hex');
        const tokenExpiry = new Date();
        tokenExpiry.setHours(tokenExpiry.getHours() + 24);
        
        // Update password in database
        const updatedUser = await prisma.user.update({
            where: {
                id: req.user.id
            },
            data: {
                password: hashSync(newPassword, 10)
            }
        });
        console.log('Password updated in database for user ID:', req.user.id);
        // Store password history for rollback
        await prisma.passwordHistory.create({
            data: {
                userId: req.user.id,
                previousPassword: originalPassword,
                rollbackToken: rollbackToken,
                tokenExpiry: tokenExpiry
            }
        });
        console.log('Password history stored for user ID:', req.user.id);
        // Try to send email notification (non-blocking)
        try {
            const { sendPasswordChangeNotification } = require('../utils/email');
            await sendPasswordChangeNotification(user.email, user.name, rollbackToken);
            console.log('Password change email sent successfully for user ID:', req.user.id);
            res.status(200).json({ message: "Password changed successfully. Confirmation email sent." });
        } catch (emailError) {
            console.error('Failed to send password change email:', emailError);
            // Don't rollback - password change was successful, just email failed
            res.status(200).json({ 
                message: "Password changed successfully. Email notification failed but your password is updated." 
            });
        }
    } catch (error) {
        console.error('Password change error:', error);
        res.status(500).json({ message: "Internal server error" });
    }
}

export const rollbackPassword = async (req: Request, res: Response) => {
    try {
        const { token } = req.query;
        
        if (!token) {
            return res.status(400).json({ message: "Rollback token is required" });
        }

        // Find the password history entry
        const passwordHistory = await prisma.passwordHistory.findUnique({
            where: {
                rollbackToken: token as string
            },
            include: {
                user: true
            }
        });

        if (!passwordHistory) {
            return res.status(400).json({ message: "Invalid rollback token" });
        }

        // Check if token has expired
        if (new Date() > passwordHistory.tokenExpiry) {
            return res.status(400).json({ message: "Rollback token has expired" });
        }

        // Check if token has already been used
        if (passwordHistory.isUsed) {
            return res.status(400).json({ message: "Rollback token has already been used" });
        }

        // Restore previous password
        await prisma.user.update({
            where: {
                id: passwordHistory.userId
            },
            data: {
                password: passwordHistory.previousPassword
            }
        });

        // Mark token as used
        await prisma.passwordHistory.update({
            where: {
                rollbackToken: token as string
            },
            data: {
                isUsed: true
            }
        });

        res.status(200).json({ 
            message: "Password has been successfully restored to your previous password. Please log in with your old password." 
        });
    } catch (error) {
        console.error('Password rollback error:', error);
        res.status(500).json({ message: "Internal server error" });
    }
}

export const changeIdentity = async (req: Request, res: Response) => {
    if (!req.user) return res.status(401).json({message: 'User not authenticated'});
    if (Number(req.params.id) !== req.user.id) return res.status(403).json({message: 'You can only update your own profile'});
    let patch: Record<string, string>;
    try { patch = profilePatch(req.body); }
    catch (error) { return res.status(400).json({message: (error as Error).message}); }
    if (!Object.keys(patch).length) return res.status(400).json({message: 'No profile changes supplied'});
    try {
        const user = await prisma.user.update({where: {id: req.user.id}, data: patch});
        return res.status(200).json(toPublicUser(user));
    } catch { return res.status(500).json({message: 'Internal server error'}); }
};

// Resend never changes password, identity or verification state.
export const resendVerification = async (req: Request, res: Response) => {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email || !email.includes('@')) return res.status(400).json({message: 'A valid email is required'});
    try {
        const user = await prisma.user.findUnique({where: {email}});
        if (user && !user.isVerified) {
            // Keep a code valid for its full lifetime, including when retrying a failed email.
            const reuse = user.otpCode && user.otpExpiry && user.otpExpiry > new Date();
            const otp = reuse ? user.otpCode! : randomInt(100000, 1000000).toString();
            if (!reuse) await prisma.user.update({where: {id: user.id}, data: {otpCode: otp, otpExpiry: new Date(Date.now() + 10 * 60 * 1000)}});
            const { sendOtpEmail } = await import('../utils/email');
            await sendOtpEmail(email, otp);
        }
        return res.json({message: 'If this account needs verification, a code has been sent. Check your email.'});
    } catch { return res.status(503).json({message: 'Verification email could not be sent. Please retry later.'}); }
};

// Forgot password - send OTP to email
export const forgotPassword = async (req: Request, res: Response) => {
    try {
        const { email } = req.body;
        
        if (!email) {
            return res.status(400).json({ message: "Email is required" });
        }

        // Check if user exists
        const user = await prisma.user.findUnique({
            where: { email }
        });

        if (!user) {
            return res.status(404).json({ message: "User not found with this email" });
        }

        if (!user.isVerified) {
            return res.status(400).json({ message: "Account not verified. Please complete registration first." });
        }

        // Generate 6-digit OTP
        const otp = randomInt(100000, 1000000).toString();
        const otpExpiry = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

        // Store OTP in user record
        await prisma.user.update({
            where: { email },
            data: {
                otpCode: otp,
                otpExpiry: otpExpiry
            }
        });

        // Send OTP email
        const { sendOtpEmail } = await import('../utils/email');
        await sendOtpEmail(email, otp);

        res.status(200).json({ 
            message: "OTP sent to your email. Please check your inbox and use the code to reset your password." 
        });
    } catch (error) {
        console.error('Forgot password error:', error);
        res.status(500).json({ message: "Internal server error" });
    }
};

// Verify OTP for password reset
export const verifyResetOtp = async (req: Request, res: Response) => {
    try {
        const { email, otp } = req.body;
        
        if (!email || !otp) {
            return res.status(400).json({ message: "Email and OTP are required" });
        }

        const user = await prisma.user.findUnique({ where: { email } });
        
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        if (!user.otpCode || !user.otpExpiry) {
            return res.status(400).json({ message: "No reset OTP found. Please request a new one." });
        }

        if (user.otpCode !== otp) {
            return res.status(400).json({ message: "Invalid OTP" });
        }

        if (user.otpExpiry < new Date()) {
            return res.status(400).json({ message: "OTP has expired. Please request a new one." });
        }

        // Generate a temporary reset token (valid for 15 minutes)
        const resetToken = require('crypto').randomBytes(32).toString('hex');
        const resetTokenExpiry = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

        await prisma.user.update({
            where: { email },
            data: {
                resetToken: resetToken,
                resetTokenExpiry: resetTokenExpiry,
                otpCode: null, // Clear the OTP
                otpExpiry: null
            }
        });

        res.status(200).json({ 
            message: "OTP verified successfully. You can now reset your password.",
            resetToken: resetToken
        });
    } catch (error) {
        console.error('Verify reset OTP error:', error);
        res.status(500).json({ message: "Internal server error" });
    }
};

// Reset password with verified token
export const resetPassword = async (req: Request, res: Response) => {
    try {
        const { resetToken, newPassword } = req.body;
        
        if (!resetToken || !newPassword) {
            return res.status(400).json({ message: "Reset token and new password are required" });
        }

        // Enforce strong password
        const strongPassword = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z\d@$!%*?&]{8,}$/;
        if (!strongPassword.test(newPassword)) {
            return res.status(400).json({ 
                message: "Password must be at least 8 characters with uppercase, lowercase, and a number." 
            });
        }

        const user = await prisma.user.findFirst({
            where: { resetToken }
        });

        if (!user) {
            return res.status(400).json({ message: "Invalid reset token" });
        }

        if (!user.resetTokenExpiry || user.resetTokenExpiry < new Date()) {
            return res.status(400).json({ message: "Reset token has expired" });
        }

        // Update password and clear reset token
        await prisma.user.update({
            where: { id: user.id },
            data: {
                password: hashSync(newPassword, 10),
                resetToken: null,
                resetTokenExpiry: null
            }
        });

        res.status(200).json({ 
            message: "Password reset successfully. You can now log in with your new password." 
        });
    } catch (error) {
        console.error('Reset password error:', error);
        res.status(500).json({ message: "Internal server error" });
    }
};

// me -> return the logged in user
export const someFunction = (req: Request, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ message: "User not authenticated" });
  }
  res.json(toPublicUser(req.user));
};
