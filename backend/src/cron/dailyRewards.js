import cron from 'node-cron';
import GameScore from '../models/GameScore.js';

export const initCronJobs = () => {
    // Run every day at 5:00 PM (Server Time)
    // '0 17 * * *'
    cron.schedule('0 17 * * *', async () => {
        console.log('⏰ [CRON] Running daily Game Leaderboard reset (5:00 PM IST)...');
        try {
            // Reset the leaderboard so the next day starts fresh
            await GameScore.deleteMany({ mode: 'memory' });
            console.log('🧹 [CRON] Leaderboard cleared for the next day.');
        } catch (error) {
            console.error('❌ [CRON] Error executing daily leaderboard reset:', error);
        }
    }, {
        scheduled: true,
        timezone: "Asia/Kolkata"
    });

    console.log('🕒 Daily Rewards Cron Job Initialized (Runs at 5:00 PM every day)');
};
