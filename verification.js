// verification.js - Standalone email verification and account management
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { 
    getAuth, 
    sendEmailVerification, 
    onAuthStateChanged,
    signInWithEmailAndPassword,
    signOut
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { 
    getFirestore, 
    doc, 
    getDoc, 
    updateDoc, 
    serverTimestamp,
    setDoc
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// Firebase configuration (same as app.js)
const firebaseConfig = {
    apiKey: "AIzaSyC9uL_BX14Z6rRpgG4MT9Tca1opJl8EviQ",
    authDomain: "dating-connect.firebaseapp.com",
    projectId: "dating-connect",
    storageBucket: "dating-connect.appspot.com",
    messagingSenderId: "1062172180210",
    appId: "1:1062172180210:web:0c9b3c1578a5dbae58da6b"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Verification constants
const VERIFICATION_TIMEOUT_DAYS = 3;
const VERIFICATION_TIMEOUT_MS = VERIFICATION_TIMEOUT_DAYS * 24 * 60 * 60 * 1000;

class VerificationManager {
    constructor() {
        this.currentUser = null;
        this.isCheckingDisabledAccount = false;
        this.isNewSignup = false; // NEW: Flag to track new signups
        this.init();
    }

    init() {
        // Listen for auth state changes
        onAuthStateChanged(auth, async (user) => {
            if (user) {
                this.currentUser = user;
                
                // Skip verification handling for new signups
                if (this.isNewSignup) {
                    this.isNewSignup = false; // Reset flag
                    return; // Don't process new signups
                }
                
                // Don't handle verification status if we're in the middle of checking a disabled account
                if (!this.isCheckingDisabledAccount) {
                    await this.handleUserVerificationStatus(user);
                }
            } else {
                this.currentUser = null;
                this.isCheckingDisabledAccount = false;
                this.isNewSignup = false; // Reset flag when user logs out
            }
        });
    }

    async handleUserVerificationStatus(user) {
        try {
            const userDoc = await getDoc(doc(db, 'users', user.uid));
            
            if (!userDoc.exists()) {
                // Create user document if it doesn't exist
                await this.createUserDocument(user);
                return;
            }

            const userData = userDoc.data();
            
            // Check if account is disabled
            if (userData.accountDisabled) {
                this.redirectToDisabledPage();
                return;
            }

            // Check verification status
            if (!user.emailVerified) {
                const now = new Date().getTime();
                const accountCreatedAt = userData.createdAt?.toDate?.()?.getTime() || now;
                const timeSinceCreation = now - accountCreatedAt;

                if (timeSinceCreation > VERIFICATION_TIMEOUT_MS) {
                    // Account not verified within 3 days - disable it
                    await this.disableUserAccount(user.uid);
                    this.redirectToDisabledPage();
                    return;
                }

                // Send verification email if not already sent recently
                await this.sendVerificationEmail(user);
            }
        } catch (error) {
            console.error('Error handling verification status:', error);
        }
    }

    async createUserDocument(user) {
        try {
            await setDoc(doc(db, 'users', user.uid), {
                email: user.email,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
                profileComplete: false,
                chatPoints: 12,
                paymentHistory: [],
                accountDisabled: false,
                verificationSentAt: serverTimestamp()
            });
            
            // Send verification email for new user
            await this.sendVerificationEmail(user);
        } catch (error) {
            console.error('Error creating user document:', error);
        }
    }

    async sendVerificationEmail(user) {
        try {
            // Check if we sent a verification email recently (last 1 hour)
            const userDoc = await getDoc(doc(db, 'users', user.uid));
            if (userDoc.exists()) {
                const userData = userDoc.data();
                const lastSent = userData.verificationSentAt?.toDate?.()?.getTime() || 0;
                const now = new Date().getTime();
                const oneHour = 60 * 60 * 1000;

                if (now - lastSent < oneHour) {
                    console.log('Verification email sent recently, skipping...');
                    return;
                }
            }

            // SIMPLE VERIFICATION - NO CUSTOM URL
            await sendEmailVerification(user);

            // Update verification sent timestamp
            await updateDoc(doc(db, 'users', user.uid), {
                verificationSentAt: serverTimestamp()
            });

            console.log('Verification email sent successfully');
            
        } catch (error) {
            console.error('Error sending verification email:', error);
        }
    }

    async disableUserAccount(userId) {
        try {
            await updateDoc(doc(db, 'users', userId), {
                accountDisabled: true,
                disabledAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });
            
            console.log(`Account ${userId} disabled due to non-verification`);
        } catch (error) {
            console.error('Error disabling user account:', error);
        }
    }

    redirectToDisabledPage() {
        // Only redirect if not already on the disabled page
        if (!window.location.pathname.includes('disabled.html')) {
            window.location.href = 'disabled.html';
        }
    }

    async checkLoginAttempt(email, password) {
        try {
            const userCredential = await signInWithEmailAndPassword(auth, email, password);
            const user = userCredential.user;
            
            // Check if account is disabled
            const userDoc = await getDoc(doc(db, 'users', user.uid));
            if (userDoc.exists() && userDoc.data().accountDisabled) {
                // Set flag to prevent auth state listener from interfering
                this.isCheckingDisabledAccount = true;
                
                // Sign out the user and redirect to disabled page
                await auth.signOut();
                this.redirectToDisabledPage();
                return false;
            }
            
            return true;
        } catch (error) {
            console.error('Login error:', error);
            throw error;
        }
    }

    async resendVerificationEmail() {
        if (!this.currentUser) {
            return;
        }

        await this.sendVerificationEmail(this.currentUser);
    }

    async checkVerificationStatus() {
        if (!this.currentUser) {
            return { verified: false, disabled: false };
        }

        try {
            // Refresh user to get latest email verification status
            await this.currentUser.reload();
            const userDoc = await getDoc(doc(db, 'users', this.currentUser.uid));
            const userData = userDoc.exists() ? userDoc.data() : {};

            return {
                verified: this.currentUser.emailVerified,
                disabled: userData.accountDisabled || false,
                createdAt: userData.createdAt
            };
        } catch (error) {
            console.error('Error checking verification status:', error);
            return { verified: false, disabled: false };
        }
    }

    // NEW: Manual check for disabled accounts (for login page)
    async manuallyCheckDisabledAccount(user) {
        try {
            const userDoc = await getDoc(doc(db, 'users', user.uid));
            if (userDoc.exists() && userDoc.data().accountDisabled) {
                this.isCheckingDisabledAccount = true;
                await auth.signOut();    
                this.redirectToDisabledPage();
                return true; // Account is disabled
            }
            return false; // Account is not disabled
        } catch (error) {
            console.error('Error manually checking disabled account:', error);
            return false;
        }
    }

    // NEW: Mark as new signup to prevent immediate redirect
    markAsNewSignup() {
        this.isNewSignup = true;
    }
}

// Initialize verification manager
const verificationManager = new VerificationManager();

// Export for use in other files
window.verificationManager = verificationManager;

// Enhanced login function that checks for disabled accounts
async function enhancedLogin(email, password) {
    return await verificationManager.checkLoginAttempt(email, password);
}

// Export enhanced login function
window.enhancedLogin = enhancedLogin;

// Auto-check verification status every minute
setInterval(() => {
    if (verificationManager.currentUser && !verificationManager.isCheckingDisabledAccount && !verificationManager.isNewSignup) {
        verificationManager.handleUserVerificationStatus(verificationManager.currentUser);
    }
}, 60000);