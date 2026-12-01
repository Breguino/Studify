// Funzione Vercel: il browser segnala un errore dell'app web, che finisce nel registro degli errori (api/_errors.js).
import { createReportHandler } from "./_errors.js";

const env = { ...process.env, SUPABASE_URL: process.env.SUPABASE_URL || "https://ujkyjbgfrzmhowqgkyrg.supabase.co" };

export default createReportHandler({ env });
