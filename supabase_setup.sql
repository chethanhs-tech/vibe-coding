-- Run this in your Supabase Dashboard SQL Editor (https://supabase.com/dashboard/project/_/sql)

-- 1. Create the table
CREATE TABLE IF NOT EXISTS chat_messages (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    role text NOT NULL,
    content text NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);

-- 2. Enable Row Level Security (RLS)
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;

-- 3. Create policies to allow the frontend to read, insert, and delete messages
CREATE POLICY "Allow public select" 
ON chat_messages FOR SELECT 
TO anon USING (true);

CREATE POLICY "Allow public insert" 
ON chat_messages FOR INSERT 
TO anon WITH CHECK (true);

CREATE POLICY "Allow public delete" 
ON chat_messages FOR DELETE 
TO anon USING (true);
