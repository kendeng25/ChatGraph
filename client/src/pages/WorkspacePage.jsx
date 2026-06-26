import ChatPage from "../components/ChatPage.jsx";
import ChatSwitcherButton from "../components/tree/ChatSwitcherButton.jsx";
import TreeCanvas from "../components/tree/TreeCanvas.jsx";

export default function WorkspacePage() {
  return (
    <main className="workspace-page">
      <section className="workspace-chat">
        <ChatPage inWorkspace />
      </section>
      <section className="workspace-tree">
        <ChatSwitcherButton />
        <TreeCanvas />
      </section>
    </main>
  );
}
