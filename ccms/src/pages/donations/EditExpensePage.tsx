import { useState, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useFinancePin } from '../../contexts/FinancePinContext'
import { ExpenseForm, expenseFields } from '../../components/ExpenseForm'
import type { ExpenseFormValues } from '../../components/ExpenseForm'
import { formatMonth, isMonthClosed } from '../../lib/givingMonth'

const expenseSchema = z.object({
  ...expenseFields,
  change_reason: z.string().max(300).optional().refine(reason => reason?.trim(), 'Please give a reason'),
})

interface DbOption { id: string; name: string }

export function EditExpensePage() {
  const { runWithPin } = useFinancePin()
  const navigate = useNavigate()
  const { id }   = useParams<{ id: string }>()
  const { user } = useAuth()
  const isSuperAdmin = user?.role === 'super_admin'

  const [categories,  setCategories]  = useState<DbOption[]>([])
  const [branches,    setBranches]    = useState<DbOption[]>([])
  const [dataLoading, setDataLoading] = useState(true)
  const [submitting,  setSubmitting]  = useState(false)

  const form = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: { change_reason: '' },
  })
  const { setValue, setError } = form

  useEffect(() => {
    if (!user?.org_id || !id) return
    const load = async () => {
      setDataLoading(true)
      const [expRes, catRes, branchRes] = await Promise.all([
        supabase
          .from('expenses')
          .select('category_id, amount, payment_method, branch_id, expense_date, notes, is_voided, corrects_id')
          .eq('id', id)
          .single(),
        supabase.from('transaction_categories')
          .select('id, name')
          .eq('org_id', user.org_id)
          .eq('type', 'expense')
          .order('name'),
        supabase.from('branches')
          .select('id, name')
          .eq('org_id', user.org_id),
      ])

      if (!catRes.error)    setCategories(catRes.data ?? [])
      if (!branchRes.error) setBranches(branchRes.data ?? [])

      if (!expRes.error && expRes.data) {
        const e = expRes.data as {
          category_id: string | null; amount: number; payment_method: string;
          branch_id: string; expense_date: string; notes: string | null;
          is_voided: boolean; corrects_id: string | null;
        }
        if (e.is_voided || e.corrects_id || isMonthClosed(e.expense_date)) {
          toast.error(
            e.is_voided ? "A voided expense can't be edited"
              : e.corrects_id ? "A correction can't be edited. Correct the original expense again instead"
                : `${formatMonth(e.expense_date)} is closed. Use Correct instead`,
          )
          navigate(`/donations/expenses/${id}`, { replace: true })
          return
        }
        if (e.category_id) setValue('category_id', e.category_id)
        setValue('amount', e.amount)
        setValue('payment_method', e.payment_method as ExpenseFormValues['payment_method'])
        setValue('branch_id', e.branch_id)
        setValue('expense_date', e.expense_date)
        if (e.notes) setValue('notes', e.notes)
      }

      setDataLoading(false)
    }
    load()
  }, [user?.org_id, id, setValue, navigate])

  const save = async (data: ExpenseFormValues) => {
    if (!user || !id) return

    if (isSuperAdmin && !data.branch_id) {
      setError('branch_id', { message: 'Please select a branch' })
      return
    }

    setSubmitting(true)
    const result = await runWithPin(() => supabase.rpc('update_expense', {
      p_expense_id: id,
      p_reason: data.change_reason?.trim(),
      p_changes: {
        category_id:    data.category_id,
        amount:         data.amount,
        payment_method: data.payment_method,
        branch_id:      isSuperAdmin ? data.branch_id : user.branch_id,
        expense_date:   data.expense_date,
        notes:          data.notes?.trim() || null,
      },
    }))
    setSubmitting(false)
    if (result.cancelled) return
    if (result.error) {
      toast.error(result.error.message)
      return
    }
    toast.success('Expense updated')
    navigate(`/donations/expenses/${id}`)
  }

  if (dataLoading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 300 }}>
        <div style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 13, color: '#9CA3AF' }}>Loading…</div>
      </div>
    )
  }

  return (
    <ExpenseForm
      title="Edit Expense"
      subtitle="Update the details of this expense"
      form={form}
      categories={categories}
      branches={branches}
      submitting={submitting}
      saveLabel="Save Changes"
      onBack={() => navigate(`/donations/expenses/${id}`)}
      onSave={save}
      askReason
    />
  )
}
