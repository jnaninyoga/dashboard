import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "Messages — JnaninYoga",
	description: "WhatsApp messages to a list of clients.",
};

export default function MessagesLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return <div className="flex flex-1 flex-col gap-6">{children}</div>;
}
