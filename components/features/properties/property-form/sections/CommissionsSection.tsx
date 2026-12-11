"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TabsContent } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { PropertyFormSectionHead } from "../PropertyFormFields";
import { usePropertyFormSections } from "../PropertyFormSectionsContext";

export function CommissionsSection() {
  const {
    isSaving,
    formData, set, users
  } = usePropertyFormSections();

  return (
  <TabsContent value="commissions" id="property-panel-commissions" aria-labelledby="property-tab-commissions" className="@container">
    <fieldset disabled={isSaving} className="min-w-0 border-0 p-0">
    <Card
      data-tour="property-commissions-section"
      className="app-card"
    >
      <PropertyFormSectionHead icon="commissions" title="Comissões e Condições" sub="Corretor e condição comercial" />
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 @[480px]:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="property-commission-type">Tipo de Comissão</Label>
            <Select
              value={formData.tipo_comissao}
              onValueChange={(v) => set("tipo_comissao", v)}
            >
              <SelectTrigger id="property-commission-type">
                <SelectValue placeholder="Selecione..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="percentual">Percentual</SelectItem>
                <SelectItem value="valor_fixo">Valor Fixo</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="property-broker">Corretor</Label>
            <Select
              value={formData.corretor_id}
              onValueChange={(v) => set("corretor_id", v)}
            >
              <SelectTrigger id="property-broker">
                <SelectValue placeholder="Selecione..." />
              </SelectTrigger>
              <SelectContent>
                {users.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-1 @[480px]:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label htmlFor="property-sale-commission">Comissão Venda ({formData.tipo_comissao === "valor_fixo" ? "R$" : "%"})</Label>
            <Input
              id="property-sale-commission"
              type="number"
              min="0"
              step={formData.tipo_comissao === "valor_fixo" ? "0.01" : "any"}
              value={formData.comissao_venda}
              onChange={(e) => set("comissao_venda", e.target.value)}
              placeholder="5"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="property-rental-commission">Comissão Locação ({formData.tipo_comissao === "valor_fixo" ? "R$" : "%"})</Label>
            <Input
              id="property-rental-commission"
              type="number"
              min="0"
              step={formData.tipo_comissao === "valor_fixo" ? "0.01" : "any"}
              value={formData.comissao_locacao}
              onChange={(e) =>
                set("comissao_locacao", e.target.value)
              }
              placeholder="100"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="property-commission-start-date">Data de Início</Label>
            <Input
              id="property-commission-start-date"
              type="date"
              value={formData.data_inicio_comissao}
              onChange={(e) =>
                set("data_inicio_comissao", e.target.value)
              }
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="property-commercial-condition">Condição Comercial</Label>
          <Textarea
            id="property-commercial-condition"
            value={formData.condicao_comercial}
            onChange={(e) =>
              set("condicao_comercial", e.target.value)
            }
            placeholder="Condições especiais..."
            rows={3}
          />
        </div>
      </CardContent>
    </Card>
      </fieldset>
  </TabsContent>
  );
}
