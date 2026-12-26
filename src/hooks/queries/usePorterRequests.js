import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiService } from '../../utils/api';

export const porterKeys = {
    all: ['porter'],
    lists: () => [...porterKeys.all, 'list'],
    details: () => [...porterKeys.all, 'detail'],
    detail: (id) => [...porterKeys.details(), id]
};

export const usePorterRequests = (options = {}) => {
    const hasToken = typeof window !== 'undefined' && !!localStorage.getItem('authToken');
    const isEnabled = options.enabled !== undefined ? (hasToken && options.enabled) : hasToken;

    return useQuery({
        queryKey: porterKeys.lists(),
        queryFn: async () => {
            const response = await apiService.porter.getAll();
            return response?.data || response || [];
        },
        enabled: isEnabled,
        staleTime: 5 * 1000,
        refetchInterval: hasToken ? 20000 : false,
        ...options
    });
};

export const usePorterRequest = (id) => {
    return useQuery({
        queryKey: porterKeys.detail(id),
        queryFn: async () => {
            const response = await apiService.porter.getById(id);
            return response?.data || response;
        },
        enabled: !!id,
        refetchInterval: 15000
    });
};

export const useUpdatePorterStatus = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, status, deliveredBy }) =>
            apiService.porter.updateStatus(id, deliveredBy ? { status, deliveredBy } : { status }),
        onSuccess: (data, variables) => {
            const updated = data?.data || { _id: variables.id, status: variables.status };

            queryClient.setQueriesData({ queryKey: porterKeys.lists() }, (oldList) => {
                if (!Array.isArray(oldList)) return oldList;
                return oldList.map(r => (String(r._id || r.id) === String(variables.id) ? { ...r, ...updated, status: variables.status } : r));
            });

            queryClient.setQueryData(porterKeys.detail(variables.id), (old) => {
                if (!old) return old;
                return { ...old, ...updated, status: variables.status };
            });

            window.dispatchEvent(new CustomEvent('porter:status_updated', {
                detail: { id: variables.id, status: variables.status, booking: updated }
            }));

            queryClient.invalidateQueries({ queryKey: porterKeys.all });
        }
    });
};

export const useDeletePorterRequest = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id) => apiService.porter.delete(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: porterKeys.all });
        }
    });
};
