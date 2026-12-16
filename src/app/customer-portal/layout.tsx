import ServiceDesk from "../../components/ServiceDesk";

export default function CustomerLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {children}

      <ServiceDesk />
    </>
  );
}
